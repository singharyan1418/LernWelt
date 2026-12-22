import { EventEmitter } from 'node:events';
import Redis from 'ioredis';
import { logStructured } from './logger.ts';

interface MemoryCacheEntry {
  value: string;
  expiresAt: number;
}

interface MemoryCounterEntry {
  count: number;
  resetAt: number;
}

export interface RedisAdapterStatus {
  mode: 'redis' | 'memory-fallback' | 'unavailable-required';
  configured: boolean;
  connected: boolean;
  requiredInProduction: boolean;
  healthy: boolean;
  lastErrorCode?: string;
}

const MAX_MEMORY_CACHE_ENTRIES = 2000;

/**
 * Managed Redis adapter (Google Cloud Memorystore / Redis).
 * - In development/local preview: degrades gracefully to bounded in-memory TTL cache + EventEmitter pub/sub.
 * - In production (when requireInProduction = true): reports healthy=false and mode="unavailable-required"
 *   instead of silently masking a missing/unreachable Redis dependency.
 */
export class RedisService {
  private readonly redisUrl?: string;
  private readonly requireInProduction: boolean;
  private pubClient: Redis | null = null;
  private subClient: Redis | null = null;
  private localBus = new EventEmitter();
  private memoryCache = new Map<string, MemoryCacheEntry>();
  private memoryCounters = new Map<string, MemoryCounterEntry>();
  private memoryLists = new Map<string, string[]>();
  private memoryHashes = new Map<string, Map<string, string>>();
  private subscriptions = new Map<string, Set<(message: string) => void>>();
  private connected = false;
  private lastErrorCode: string | undefined;
  private circuitOpenUntil = 0;

  constructor(redisUrl?: string, options?: { requireInProduction?: boolean }) {
    this.redisUrl = redisUrl;
    this.requireInProduction = Boolean(options?.requireInProduction);
    this.localBus.setMaxListeners(50);

    if (redisUrl) {
      this.initializeClients(redisUrl);
    } else if (this.requireInProduction) {
      this.lastErrorCode = 'REDIS_URL_MISSING';
      logStructured('ERROR', 'redis_required_missing_in_production', {
        hint: 'Set REDIS_URL in Secret Manager (Cloud Memorystore) for multi-instance production.',
      });
    }
  }

  private initializeClients(url: string): void {
    try {
      const commonOptions = {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
        enableOfflineQueue: false,
        connectTimeout: 4000,
        retryStrategy: (times: number) => {
          if (times > 8) return this.requireInProduction ? 10000 : null;
          return Math.min(3000, times * 400);
        },
        ...(url.startsWith('rediss://') ? { tls: {} } : {}),
      };

      this.pubClient = new Redis(url, commonOptions);
      this.subClient = new Redis(url, commonOptions);

      this.pubClient.on('ready', () => {
        this.connected = true;
        this.lastErrorCode = undefined;
        this.circuitOpenUntil = 0;
        logStructured('INFO', 'redis_connected', { role: 'publisher' });
      });

      this.pubClient.on('error', (err: any) => {
        this.connected = false;
        this.lastErrorCode = err?.code || 'REDIS_ERROR';
        this.circuitOpenUntil = Date.now() + 15000;
        if (this.requireInProduction) {
          logStructured('ERROR', 'redis_connection_error', { code: this.lastErrorCode });
        }
      });

      this.subClient.on('ready', () => {
        for (const channel of this.subscriptions.keys()) {
          void this.subClient?.subscribe(channel).catch(() => {});
        }
      });

      this.subClient.on('error', () => {
        // pubClient logs the structured error
      });

      this.subClient.on('message', (channel: string, message: string) => {
        const handlers = this.subscriptions.get(channel);
        if (!handlers) return;
        for (const fn of handlers) {
          try {
            fn(message);
          } catch {
            // Isolate subscriber failures
          }
        }
      });

      void this.pubClient.connect().catch(() => {
        this.circuitOpenUntil = Date.now() + 15000;
      });
      void this.subClient.connect().catch(() => {});
    } catch {
      this.pubClient = null;
      this.subClient = null;
      this.connected = false;
      this.lastErrorCode = 'REDIS_INIT_FAILED';
    }
  }

  private canUseRedis(): boolean {
    return Boolean(this.pubClient && this.connected && Date.now() >= this.circuitOpenUntil);
  }

  public getRawUrl(): string | undefined {
    return this.redisUrl;
  }

  public getStatus(): RedisAdapterStatus {
    const active = this.canUseRedis();
    if (active) {
      return {
        mode: 'redis',
        configured: Boolean(this.redisUrl),
        connected: true,
        requiredInProduction: this.requireInProduction,
        healthy: true,
      };
    }

    if (this.requireInProduction) {
      return {
        mode: 'unavailable-required',
        configured: Boolean(this.redisUrl),
        connected: false,
        requiredInProduction: true,
        healthy: false,
        lastErrorCode: this.lastErrorCode || 'REDIS_DISCONNECTED',
      };
    }

    return {
      mode: 'memory-fallback',
      configured: Boolean(this.redisUrl),
      connected: false,
      requiredInProduction: false,
      healthy: true,
      ...(this.lastErrorCode ? { lastErrorCode: this.lastErrorCode } : {}),
    };
  }

  public async get(key: string): Promise<string | null> {
    if (this.canUseRedis()) {
      try {
        return await this.pubClient!.get(key);
      } catch {
        this.circuitOpenUntil = Date.now() + 10000;
      }
    }
    const entry = this.memoryCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.memoryCache.delete(key);
      return null;
    }
    return entry.value;
  }

  public async setEx(key: string, ttlSeconds: number, value: string): Promise<void> {
    const safeTtl = Math.max(1, Math.floor(ttlSeconds));
    if (this.canUseRedis()) {
      try {
        await this.pubClient!.set(key, value, 'EX', safeTtl);
        return;
      } catch {
        this.circuitOpenUntil = Date.now() + 10000;
      }
    }
    if (this.memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
      const oldestKey = this.memoryCache.keys().next().value;
      if (oldestKey) this.memoryCache.delete(oldestKey);
    }
    this.memoryCache.set(key, {
      value,
      expiresAt: Date.now() + safeTtl * 1000,
    });
  }

  public async del(key: string): Promise<void> {
    if (this.canUseRedis()) {
      try {
        await this.pubClient!.del(key);
      } catch {
        // Continue to clear local fallback
      }
    }
    this.memoryCache.delete(key);
  }

  /**
   * Distributed list push + drain for WebRTC/HTTP fallback signal queues.
   */
  public async pushQueueItem(key: string, value: string, maxItems: number = 80, ttlSec: number = 300): Promise<void> {
    if (this.canUseRedis()) {
      try {
        await this.pubClient!.rpush(key, value);
        await this.pubClient!.ltrim(key, -maxItems, -1);
        await this.pubClient!.expire(key, ttlSec);
        return;
      } catch {
        this.circuitOpenUntil = Date.now() + 10000;
      }
    }
    const list = this.memoryLists.get(key) || [];
    list.push(value);
    while (list.length > maxItems) list.shift();
    this.memoryLists.set(key, list);
  }

  public async drainQueue(key: string): Promise<string[]> {
    if (this.canUseRedis()) {
      try {
        const items = await this.pubClient!.lrange(key, 0, -1);
        await this.pubClient!.del(key);
        return items || [];
      } catch {
        this.circuitOpenUntil = Date.now() + 10000;
      }
    }
    const items = this.memoryLists.get(key) || [];
    this.memoryLists.delete(key);
    return items;
  }

  /**
   * Distributed hash helpers for shared online presence snapshots across Cloud Run instances.
   */
  public async hset(hashKey: string, field: string, value: string): Promise<void> {
    if (this.canUseRedis()) {
      try {
        await this.pubClient!.hset(hashKey, field, value);
        return;
      } catch {
        this.circuitOpenUntil = Date.now() + 10000;
      }
    }
    let map = this.memoryHashes.get(hashKey);
    if (!map) {
      map = new Map();
      this.memoryHashes.set(hashKey, map);
    }
    map.set(field, value);
  }

  public async hdel(hashKey: string, field: string): Promise<void> {
    if (this.canUseRedis()) {
      try {
        await this.pubClient!.hdel(hashKey, field);
      } catch {}
    }
    this.memoryHashes.get(hashKey)?.delete(field);
  }

  public async hgetall(hashKey: string): Promise<Record<string, string>> {
    if (this.canUseRedis()) {
      try {
        return await this.pubClient!.hgetall(hashKey);
      } catch {
        this.circuitOpenUntil = Date.now() + 10000;
      }
    }
    const out: Record<string, string> = {};
    const map = this.memoryHashes.get(hashKey);
    if (map) {
      for (const [k, v] of map.entries()) out[k] = v;
    }
    return out;
  }

  /**
   * Distributed fixed-window counter for rate limiting and daily AI budgets across Cloud Run instances.
   */
  public async incrementWindow(
    key: string,
    windowMs: number
  ): Promise<{ count: number; resetAt: number }> {
    const now = Date.now();
    const ttlSeconds = Math.max(1, Math.ceil(windowMs / 1000));

    if (this.canUseRedis()) {
      try {
        const count = await this.pubClient!.incr(key);
        if (count === 1) {
          await this.pubClient!.expire(key, ttlSeconds);
        }
        const pttl = await this.pubClient!.pttl(key);
        return {
          count,
          resetAt: now + (pttl > 0 ? pttl : windowMs),
        };
      } catch {
        this.circuitOpenUntil = Date.now() + 10000;
      }
    }

    const existing = this.memoryCounters.get(key);
    if (!existing || now >= existing.resetAt) {
      const next = { count: 1, resetAt: now + windowMs };
      if (this.memoryCounters.size > 10000) {
        this.pruneMemoryCounters(now);
      }
      this.memoryCounters.set(key, next);
      return next;
    }
    existing.count += 1;
    return existing;
  }

  private pruneMemoryCounters(now: number): void {
    for (const [k, v] of this.memoryCounters.entries()) {
      if (now >= v.resetAt) this.memoryCounters.delete(k);
    }
  }

  public async publish(channel: string, message: string): Promise<void> {
    if (this.canUseRedis()) {
      try {
        await this.pubClient!.publish(channel, message);
        return;
      } catch {
        this.circuitOpenUntil = Date.now() + 10000;
      }
    }
    this.localBus.emit(channel, message);
  }

  public async subscribe(channel: string, handler: (message: string) => void): Promise<void> {
    let set = this.subscriptions.get(channel);
    if (!set) {
      set = new Set();
      this.subscriptions.set(channel, set);
      this.localBus.on(channel, (msg: string) => {
        const handlers = this.subscriptions.get(channel);
        if (!handlers) return;
        for (const fn of handlers) {
          try {
            fn(msg);
          } catch {
            // Isolate subscriber failures
          }
        }
      });
      if (this.subClient && this.connected) {
        try {
          await this.subClient.subscribe(channel);
        } catch {
          // Fallback already wired
        }
      }
    }
    set.add(handler);
  }

  public async ping(timeoutMs: number = 1500): Promise<{ ok: boolean; latencyMs: number }> {
    const start = Date.now();
    if (!this.canUseRedis()) return { ok: false, latencyMs: 0 };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const res = await Promise.race([
        this.pubClient!.ping(),
        new Promise<string>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
        }),
      ]);
      return { ok: res === 'PONG', latencyMs: Date.now() - start };
    } catch {
      return { ok: false, latencyMs: Date.now() - start };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  public async close(): Promise<void> {
    const closers: Promise<unknown>[] = [];
    if (this.pubClient) {
      closers.push(this.pubClient.quit().catch(() => this.pubClient?.disconnect()));
      this.pubClient = null;
    }
    if (this.subClient) {
      closers.push(this.subClient.quit().catch(() => this.subClient?.disconnect()));
      this.subClient = null;
    }
    this.connected = false;
    await Promise.allSettled(closers);
  }
}
