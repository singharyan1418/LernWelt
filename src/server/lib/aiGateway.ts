import crypto from 'node:crypto';
import { RedisService } from './redis.ts';
import { logAiUsageInDb } from '../../db/repositories.ts';
import { getUtcDateKey, incrementAiDailyUsageInDb } from '../../db/authPersistence.ts';
import { recordAiCostMetric } from './telemetry.ts';

export function buildAiCacheKey(namespace: string, parts: Record<string, unknown>): string {
  const canonical = JSON.stringify(parts, Object.keys(parts).sort());
  const digest = crypto.createHash('sha256').update(canonical).digest('hex');
  return `ai:${namespace}:${digest}`;
}

export function isTransientAiError(err: any): boolean {
  if (!err) return false;
  const status = err.status || err.statusCode || err.code;
  if (
    status === 429 ||
    status === 503 ||
    status === 504 ||
    status === 'UNAVAILABLE' ||
    status === 'RESOURCE_EXHAUSTED'
  ) {
    return true;
  }
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('429') ||
    msg.includes('timed out') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('unavailable')
  );
}

export function estimateAiCostMicroUsd(
  promptChars: number,
  responseChars: number,
  microUsdPer1kChars: number = 150
): number {
  const totalChars = Math.max(0, promptChars) + Math.max(0, responseChars);
  return Math.max(1, Math.ceil((totalChars / 1000) * microUsdPer1kChars));
}

export async function executeAiWithRetry<T>(params: {
  operation: () => Promise<T>;
  timeoutMs: number;
  maxAttempts?: number;
}): Promise<T> {
  const attempts = Math.min(3, Math.max(1, params.maxAttempts ?? 2));
  let lastErr: unknown;

  for (let i = 0; i < attempts; i++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        params.operation(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`AI request timed out after ${params.timeoutMs}ms`)),
            params.timeoutMs
          );
        }),
      ]);
      if (timer) clearTimeout(timer);
      return result;
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastErr = err;
      if (!isTransientAiError(err) || i === attempts - 1) {
        throw err;
      }
      const backoffMs = 200 * Math.pow(2, i) + Math.floor(Math.random() * 120);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
  throw lastErr;
}

export interface AiBudgetConfig {
  userDailyLimit: number;
  globalDailyLimit: number;
  estimatedMicroUsdPer1kChars: number;
}

export class AiGatewayService {
  private readonly redis: RedisService;
  private readonly cacheTtlSeconds: number;
  private readonly budget: AiBudgetConfig;

  constructor(
    redis: RedisService,
    cacheTtlSeconds: number = 600,
    budget?: Partial<AiBudgetConfig>
  ) {
    this.redis = redis;
    this.cacheTtlSeconds = cacheTtlSeconds;
    this.budget = {
      userDailyLimit: budget?.userDailyLimit ?? 200,
      globalDailyLimit: budget?.globalDailyLimit ?? 25000,
      estimatedMicroUsdPer1kChars: budget?.estimatedMicroUsdPer1kChars ?? 150,
    };
  }

  /**
   * Enforces distributed daily per-user and global Gemini API request ceilings.
   */
  public async checkAndConsumeDailyBudget(subjectKey: string): Promise<{
    allowed: boolean;
    reason?: 'user_daily_limit' | 'global_daily_limit';
    userCount: number;
    globalCount: number;
  }> {
    const day = getUtcDateKey();
    const oneDayMs = 24 * 60 * 60 * 1000;
    const safeSubject = (subjectKey || 'anonymous').slice(0, 80);

    const [userWin, globalWin] = await Promise.all([
      this.redis.incrementWindow(`ai:quota:u:${day}:${safeSubject}`, oneDayMs),
      this.redis.incrementWindow(`ai:quota:g:${day}`, oneDayMs),
    ]);

    if (globalWin.count > this.budget.globalDailyLimit) {
      recordAiCostMetric(0, true);
      return {
        allowed: false,
        reason: 'global_daily_limit',
        userCount: userWin.count,
        globalCount: globalWin.count,
      };
    }

    if (userWin.count > this.budget.userDailyLimit) {
      recordAiCostMetric(0, true);
      return {
        allowed: false,
        reason: 'user_daily_limit',
        userCount: userWin.count,
        globalCount: globalWin.count,
      };
    }

    return {
      allowed: true,
      userCount: userWin.count,
      globalCount: globalWin.count,
    };
  }

  public async getCachedJson<T>(key: string): Promise<T | null> {
    const raw = await this.redis.get(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  public async setCachedJson<T>(key: string, payload: T, ttlSeconds?: number): Promise<void> {
    try {
      await this.redis.setEx(key, ttlSeconds ?? this.cacheTtlSeconds, JSON.stringify(payload));
    } catch {
      // Cache failures must never interrupt AI responses
    }
  }

  public recordUsage(entry: {
    userId?: string | null;
    feature: 'analyze' | 'chat' | 'stream' | 'drills' | 'pronunciation';
    modelUsed?: string | null;
    targetLanguage?: string | null;
    cefrLevel?: string | null;
    latencyMs: number;
    cacheHit?: boolean;
    promptChars?: number;
    responseChars?: number;
    status: 'ok' | 'fallback' | 'rate_limited' | 'error';
  }): void {
    const promptChars = entry.promptChars || 0;
    const responseChars = entry.responseChars || 0;
    const estimatedMicroUsd = entry.cacheHit
      ? 0
      : estimateAiCostMicroUsd(promptChars, responseChars, this.budget.estimatedMicroUsdPer1kChars);

    recordAiCostMetric(estimatedMicroUsd, false);
    void logAiUsageInDb(entry);
    if (!entry.cacheHit && entry.status === 'ok') {
      void incrementAiDailyUsageInDb({
        scopeKey: 'global',
        promptChars,
        responseChars,
        estimatedCostMicroUsd: estimatedMicroUsd,
      });
      if (entry.userId) {
        void incrementAiDailyUsageInDb({
          scopeKey: `user:${entry.userId}`,
          promptChars,
          responseChars,
          estimatedCostMicroUsd: estimatedMicroUsd,
        });
      }
    }
  }
}
