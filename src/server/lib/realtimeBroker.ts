import { RedisService } from './redis.ts';
import type { RuntimeConfig } from '../config/env.ts';

export type BrokerEnvelope =
  | {
      instanceId: string;
      kind: 'room_broadcast';
      roomId: string;
      excludePeerId?: string;
      excludeSenderId?: string;
      payload: Record<string, unknown>;
    }
  | {
      instanceId: string;
      kind: 'direct_peer';
      targetId: string;
      payload: Record<string, unknown>;
    }
  | {
      instanceId: string;
      kind: 'global_broadcast';
      payload: Record<string, unknown>;
    };

export const WS_BROKER_CHANNEL = 'lernwelt:ws:events:v1';

/**
 * Coordinates WebSocket fan-out across horizontally scaled backend instances
 * via Redis Pub/Sub (falling back safely to local-only delivery when Redis is unset).
 */
export class RealtimeBroker {
  private readonly redis: RedisService;
  private readonly instanceId: string;
  private seenMessageIds = new Map<string, number>();
  private socketRateWindows = new Map<string, { count: number; resetAt: number }>();

  constructor(redis: RedisService, instanceId: string) {
    this.redis = redis;
    this.instanceId = instanceId;
  }

  public async startListening(onRemoteEvent: (event: BrokerEnvelope) => void): Promise<void> {
    await this.redis.subscribe(WS_BROKER_CHANNEL, (raw) => {
      try {
        const parsed = JSON.parse(raw) as BrokerEnvelope;
        if (!parsed || parsed.instanceId === this.instanceId) {
          return; // Skip self-emitted envelopes to avoid duplicate delivery
        }
        onRemoteEvent(parsed);
      } catch {
        // Ignore malformed broker envelopes
      }
    });
  }

  public publishRoomBroadcast(params: {
    roomId: string;
    payload: Record<string, unknown>;
    excludePeerId?: string;
    excludeSenderId?: string;
  }): void {
    const envelope: BrokerEnvelope = {
      instanceId: this.instanceId,
      kind: 'room_broadcast',
      roomId: params.roomId,
      excludePeerId: params.excludePeerId,
      excludeSenderId: params.excludeSenderId,
      payload: params.payload,
    };
    void this.redis.publish(WS_BROKER_CHANNEL, JSON.stringify(envelope));
  }

  public publishDirectPeer(targetId: string, payload: Record<string, unknown>): void {
    const envelope: BrokerEnvelope = {
      instanceId: this.instanceId,
      kind: 'direct_peer',
      targetId,
      payload,
    };
    void this.redis.publish(WS_BROKER_CHANNEL, JSON.stringify(envelope));
  }

  public publishGlobalBroadcast(payload: Record<string, unknown>): void {
    const envelope: BrokerEnvelope = {
      instanceId: this.instanceId,
      kind: 'global_broadcast',
      payload,
    };
    void this.redis.publish(WS_BROKER_CHANNEL, JSON.stringify(envelope));
  }

  /**
   * Deduplicates retried client messages using clientMessageId over a bounded TTL window.
   * Returns true if the message is a duplicate and should be skipped.
   */
  public isDuplicateMessage(key: string, ttlMs: number = 120000): boolean {
    const now = Date.now();
    if (this.seenMessageIds.size > 5000) {
      for (const [k, exp] of this.seenMessageIds.entries()) {
        if (now >= exp) this.seenMessageIds.delete(k);
      }
    }
    const existing = this.seenMessageIds.get(key);
    if (existing && now < existing) return true;
    this.seenMessageIds.set(key, now + ttlMs);
    return false;
  }

  /**
   * Per-socket WebSocket rate limiter to protect against message flooding.
   */
  public allowSocketMessage(socketKey: string, maxPer10s: number): boolean {
    const now = Date.now();
    const existing = this.socketRateWindows.get(socketKey);
    if (!existing || now >= existing.resetAt) {
      this.socketRateWindows.set(socketKey, { count: 1, resetAt: now + 10000 });
      return true;
    }
    existing.count += 1;
    return existing.count <= maxPer10s;
  }

  public clearSocketState(socketKey: string): void {
    this.socketRateWindows.delete(socketKey);
  }
}

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

/**
 * Generates server-controlled WebRTC ICE server config (STUN + optional TURN from env).
 * Never exposes TURN secrets when unset; returns working public STUN defaults.
 */
export function buildIceServersConfig(config: RuntimeConfig): {
  iceServers: IceServerEntry[];
  turnConfigured: boolean;
} {
  const iceServers: IceServerEntry[] = [
    {
      urls: config.stunUrls.length > 0 ? config.stunUrls : ['stun:stun.l.google.com:19302'],
    },
  ];

  const turnConfigured = Boolean(
    config.turnUrls.length > 0 && config.turnUsername && config.turnCredential
  );

  if (turnConfigured) {
    iceServers.push({
      urls: config.turnUrls,
      username: config.turnUsername,
      credential: config.turnCredential,
    });
  }

  return { iceServers, turnConfigured };
}
