/**
 * Centralized, typed runtime configuration loader.
 * Reads exclusively from process.env and NEVER logs secret values.
 */

function parsePositiveInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(num)));
}

function parseOriginList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter((s) => /^https?:\/\//i.test(s));
}

export interface RuntimeConfig {
  nodeEnv: string;
  isProduction: boolean;
  appUrl: string | undefined;
  cdnBaseUrl: string | undefined;
  instanceId: string;
  corsAllowedOrigins: string[];
  redisUrl: string | undefined;
  requireRedisInProduction: boolean;
  gcsBucket: string | undefined;
  gcsPublicBaseUrl: string | undefined;
  paymentProvider: string;
  paymentWebhookSecret: string | undefined;
  turnUrls: string[];
  turnUsername: string | undefined;
  turnCredential: string | undefined;
  turnSharedSecret: string | undefined;
  turnCredentialTtlSeconds: number;
  stunUrls: string[];
  geminiConfigured: boolean;
  metricsToken: string | undefined;
  enableDemoAccounts: boolean;
  rateLimits: {
    globalPerMin: number;
    authPerMin: number;
    aiPerMin: number;
    paymentPerMin: number;
    wsMessagesPer10s: number;
  };
  ai: {
    primaryTimeoutMs: number;
    fallbackTimeoutMs: number;
    maxPromptChars: number;
    cacheTtlSeconds: number;
    userDailyLimit: number;
    globalDailyLimit: number;
    estimatedMicroUsdPer1kChars: number;
  };
  ws: {
    heartbeatMs: number;
    maxPayloadBytes: number;
  };
}

export function loadRuntimeConfig(): RuntimeConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';
  const appUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
  const cdnBaseUrl = process.env.CDN_BASE_URL?.trim().replace(/\/+$/, '') || undefined;
  const configuredOrigins = parseOriginList(process.env.CORS_ALLOWED_ORIGINS);
  if (appUrl && !configuredOrigins.includes(appUrl)) {
    configuredOrigins.push(appUrl);
  }

  const rawTurnUrls = (process.env.TURN_URLS || '')
    .split(',')
    .map((u) => u.trim())
    .filter((u) => /^turns?:/i.test(u));

  const rawStunUrls = (
    process.env.STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302'
  )
    .split(',')
    .map((u) => u.trim())
    .filter((u) => /^stun:/i.test(u));

  const geminiKey = process.env.GEMINI_API_KEY;
  const geminiConfigured = Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY');

  // Demo accounts are STRICTLY disabled in production (never auto-seeded with hardcoded passwords)
  const enableDemoAccounts = !isProduction && process.env.ENABLE_DEMO_ACCOUNTS === 'true';

  // In production, Redis is required unless explicitly overridden during single-instance staging
  const requireRedisInProduction =
    isProduction && process.env.ALLOW_MEMORY_REDIS_IN_PROD !== 'true';

  return {
    nodeEnv,
    isProduction,
    appUrl,
    cdnBaseUrl,
    instanceId:
      process.env.K_REVISION ||
      process.env.INSTANCE_ID ||
      `lw-${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
    corsAllowedOrigins: configuredOrigins,
    redisUrl: process.env.REDIS_URL?.trim() || undefined,
    requireRedisInProduction,
    gcsBucket: process.env.GCS_BUCKET?.trim() || undefined,
    gcsPublicBaseUrl:
      process.env.GCS_PUBLIC_BASE_URL?.trim().replace(/\/+$/, '') || cdnBaseUrl || undefined,
    paymentProvider: (process.env.PAYMENT_PROVIDER || 'internal').trim().toLowerCase(),
    paymentWebhookSecret: process.env.PAYMENT_WEBHOOK_SECRET?.trim() || undefined,
    turnUrls: rawTurnUrls,
    turnUsername: process.env.TURN_USERNAME?.trim() || undefined,
    turnCredential: process.env.TURN_CREDENTIAL?.trim() || undefined,
    turnSharedSecret: process.env.TURN_SHARED_SECRET?.trim() || undefined,
    turnCredentialTtlSeconds: parsePositiveInt(process.env.TURN_CREDENTIAL_TTL_SECONDS, 3600, 300, 86400),
    stunUrls: rawStunUrls,
    geminiConfigured,
    metricsToken: process.env.METRICS_TOKEN?.trim() || undefined,
    enableDemoAccounts,
    rateLimits: {
      globalPerMin: parsePositiveInt(process.env.RATE_LIMIT_GLOBAL_PER_MIN, 240, 20, 5000),
      authPerMin: parsePositiveInt(process.env.RATE_LIMIT_AUTH_PER_MIN, 25, 5, 300),
      aiPerMin: parsePositiveInt(process.env.RATE_LIMIT_AI_PER_MIN, 30, 5, 500),
      paymentPerMin: parsePositiveInt(process.env.RATE_LIMIT_PAYMENT_PER_MIN, 15, 3, 120),
      wsMessagesPer10s: parsePositiveInt(process.env.RATE_LIMIT_WS_PER_10S, 60, 10, 500),
    },
    ai: {
      primaryTimeoutMs: parsePositiveInt(process.env.AI_PRIMARY_TIMEOUT_MS, 9000, 2000, 45000),
      fallbackTimeoutMs: parsePositiveInt(process.env.AI_FALLBACK_TIMEOUT_MS, 18000, 2000, 45000),
      maxPromptChars: parsePositiveInt(process.env.AI_MAX_PROMPT_CHARS, 4000, 200, 20000),
      cacheTtlSeconds: parsePositiveInt(process.env.AI_CACHE_TTL_SECONDS, 600, 30, 86400),
      userDailyLimit: parsePositiveInt(process.env.AI_USER_DAILY_LIMIT, 200, 5, 50000),
      globalDailyLimit: parsePositiveInt(process.env.AI_GLOBAL_DAILY_LIMIT, 25000, 50, 5000000),
      estimatedMicroUsdPer1kChars: parsePositiveInt(
        process.env.AI_ESTIMATED_MICRO_USD_PER_1K_CHARS,
        150,
        1,
        100000
      ),
    },
    ws: {
      heartbeatMs: parsePositiveInt(process.env.WS_HEARTBEAT_MS, 25000, 5000, 60000),
      maxPayloadBytes: parsePositiveInt(process.env.WS_MAX_PAYLOAD_BYTES, 128 * 1024, 16 * 1024, 1024 * 1024),
    },
  };
}

export const runtimeConfig = loadRuntimeConfig();
