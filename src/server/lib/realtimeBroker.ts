import crypto from 'node:crypto';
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
export const PRESENCE_HASH_KEY = 'lernwelt:presence:online:v1';

/**
 * Coordinates WebSocket fan-out, signal queues, and shared online presence
 * across horizontally scaled backend instances via Redis Pub/Sub & Hashes.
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
          return;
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

  public async pushSharedSignal(targetId: string, signal: Record<string, unknown>): Promise<void> {
    await this.redis.pushQueueItem(`lw:sig:${targetId}`, JSON.stringify(signal), 80, 300);
  }

  public async drainSharedSignals(targetId: string): Promise<Array<Record<string, unknown>>> {
    const rawItems = await this.redis.drainQueue(`lw:sig:${targetId}`);
    const out: Array<Record<string, unknown>> = [];
    for (const raw of rawItems) {
      try {
        out.push(JSON.parse(raw));
      } catch {}
    }
    return out;
  }

  public async setSharedPresence(userId: string, userRecord: Record<string, unknown>): Promise<void> {
    await this.redis.hset(PRESENCE_HASH_KEY, userId, JSON.stringify(userRecord));
  }

  public async removeSharedPresence(userId: string): Promise<void> {
    await this.redis.hdel(PRESENCE_HASH_KEY, userId);
  }

  public async listSharedOnlinePresence(maxAgeMs: number = 120000): Promise<Array<Record<string, unknown>>> {
    const all = await this.redis.hgetall(PRESENCE_HASH_KEY);
    const now = Date.now();
    const out: Array<Record<string, unknown>> = [];
    for (const [uid, raw] of Object.entries(all)) {
      try {
        const parsed = JSON.parse(raw);
        if (now - Number(parsed.lastSeen || 0) < maxAgeMs) {
          out.push(parsed);
        } else {
          void this.redis.hdel(PRESENCE_HASH_KEY, uid);
        }
      } catch {}
    }
    return out;
  }

  /**
   * Deduplicates retried client messages using clientMessageId over a bounded TTL window.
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
 * Mints time-limited coturn REST API credentials (HMAC-SHA1) when TURN_SHARED_SECRET is set.
 * Falls back to static TURN_USERNAME/TURN_CREDENTIAL if configured.
 */
export function buildEphemeralTurnCredentials(params: {
  sharedSecret: string;
  userId?: string;
  ttlSeconds?: number;
  nowSeconds?: number;
}): { username: string; credential: string; expiresAtSeconds: number } {
  const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ttl = Math.min(86400, Math.max(300, params.ttlSeconds ?? 3600));
  const expiresAtSeconds = nowSec + ttl;
  const safeUser = (params.userId || 'lernwelt').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  const username = `${expiresAtSeconds}:${safeUser}`;
  const credential = crypto
    .createHmac('sha1', params.sharedSecret)
    .update(username)
    .digest('base64');
  return { username, credential, expiresAtSeconds };
}

/**
 * Generates server-controlled WebRTC ICE server config (STUN + optional TURN ephemeral or static).
 */
export function buildIceServersConfig(
  config: RuntimeConfig,
  userId?: string
): {
  iceServers: IceServerEntry[];
  turnConfigured: boolean;
  turnMode: 'ephemeral-hmac' | 'static' | 'stun-only';
  ttlSeconds?: number;
} {
  const iceServers: IceServerEntry[] = [
    {
      urls: config.stunUrls.length > 0 ? config.stunUrls : ['stun:stun.l.google.com:19302'],
    },
  ];

  if (config.turnUrls.length > 0 && config.turnSharedSecret) {
    const creds = buildEphemeralTurnCredentials({
      sharedSecret: config.turnSharedSecret,
      userId,
      ttlSeconds: config.turnCredentialTtlSeconds,
    });
    iceServers.push({
      urls: config.turnUrls,
      username: creds.username,
      credential: creds.credential,
    });
    return {
      iceServers,
      turnConfigured: true,
      turnMode: 'ephemeral-hmac',
      ttlSeconds: config.turnCredentialTtlSeconds,
    };
  }

  if (config.turnUrls.length > 0 && config.turnUsername && config.turnCredential) {
    iceServers.push({
      urls: config.turnUrls,
      username: config.turnUsername,
      credential: config.turnCredential,
    });
    return {
      iceServers,
      turnConfigured: true,
      turnMode: 'static',
    };
  }

  return { iceServers, turnConfigured: false, turnMode: 'stun-only' };
}
