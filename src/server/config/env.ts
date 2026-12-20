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
  instanceId: string;
  corsAllowedOrigins: string[];
  redisUrl: string | undefined;
  gcsBucket: string | undefined;
  gcsPublicBaseUrl: string | undefined;
  paymentProvider: string;
  paymentWebhookSecret: string | undefined;
  turnUrls: string[];
  turnUsername: string | undefined;
  turnCredential: string | undefined;
  stunUrls: string[];
  geminiConfigured: boolean;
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
  };
  ws: {
    heartbeatMs: number;
    maxPayloadBytes: number;
  };
}

export function loadRuntimeConfig(): RuntimeConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const appUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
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

  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    appUrl,
    instanceId:
      process.env.K_REVISION ||
      process.env.INSTANCE_ID ||
      `lw-${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
    corsAllowedOrigins: configuredOrigins,
    redisUrl: process.env.REDIS_URL?.trim() || undefined,
    gcsBucket: process.env.GCS_BUCKET?.trim() || undefined,
    gcsPublicBaseUrl: process.env.GCS_PUBLIC_BASE_URL?.trim().replace(/\/+$/, '') || undefined,
    paymentProvider: (process.env.PAYMENT_PROVIDER || 'internal').trim().toLowerCase(),
    paymentWebhookSecret: process.env.PAYMENT_WEBHOOK_SECRET?.trim() || undefined,
    turnUrls: rawTurnUrls,
    turnUsername: process.env.TURN_USERNAME?.trim() || undefined,
    turnCredential: process.env.TURN_CREDENTIAL?.trim() || undefined,
    stunUrls: rawStunUrls,
    geminiConfigured,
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
    },
    ws: {
      heartbeatMs: parsePositiveInt(process.env.WS_HEARTBEAT_MS, 25000, 5000, 60000),
      maxPayloadBytes: parsePositiveInt(process.env.WS_MAX_PAYLOAD_BYTES, 128 * 1024, 16 * 1024, 1024 * 1024),
    },
  };
}

export const runtimeConfig = loadRuntimeConfig();
