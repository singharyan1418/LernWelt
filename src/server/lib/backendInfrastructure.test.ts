import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  isSafeObjectKey,
  sanitizePlainText,
  verifyHmacSignature,
} from './security.ts';
import {
  generateSafeObjectKey,
  hasValidImageSignature,
  ObjectStorageService,
  validateAvatarDataUri,
} from './storage.ts';
import {
  derivePaymentIdempotencyKey,
  isSubscriptionCurrentlyActive,
  resolveAuthoritativeTeacherPlan,
  verifyPaymentWebhook,
} from './payments.ts';
import {
  AiGatewayService,
  buildAiCacheKey,
  estimateAiCostMicroUsd,
  isTransientAiError,
} from './aiGateway.ts';
import {
  buildEphemeralTurnCredentials,
  buildIceServersConfig,
  RealtimeBroker,
} from './realtimeBroker.ts';
import { RedisService } from './redis.ts';
import { formatPrometheusMetrics } from './telemetry.ts';
import { loadRuntimeConfig } from '../config/env.ts';
import { ServerAuthManager } from '../../services/serverAuthStore.ts';

test('sanitizePlainText removes control bytes and trims safely', () => {
  assert.equal(sanitizePlainText('  hello\u0000world\u0007  ', 20), 'helloworld');
  assert.equal(sanitizePlainText('abcdef', 3), 'abc');
});

test('isSafeObjectKey blocks path traversal attempts', () => {
  assert.equal(isSafeObjectKey('avatars/u123/photo.png'), true);
  assert.equal(isSafeObjectKey('../etc/passwd'), false);
  assert.equal(isSafeObjectKey('/leading/slash.png'), false);
  assert.equal(isSafeObjectKey('avatars\\win\\path.png'), false);
});

test('verifyHmacSignature validates matching SHA-256 HMAC in constant time', () => {
  const secret = 'test_webhook_secret';
  const body = JSON.stringify({ event: 'payment.captured', orderId: 'ord_123' });
  const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');

  assert.equal(verifyHmacSignature({ rawPayload: body, signatureHeader: sig, secret }), true);
  assert.equal(verifyHmacSignature({ rawPayload: body, signatureHeader: `sha256=${sig}`, secret }), true);
  assert.equal(verifyHmacSignature({ rawPayload: body, signatureHeader: 'deadbeef', secret }), false);
  assert.equal(verifyHmacSignature({ rawPayload: body, signatureHeader: sig, secret: undefined }), false);
});

test('storage validates PNG magic bytes and rejects spoofed JPEG header', () => {
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  assert.equal(hasValidImageSignature(pngBytes, 'image/png'), true);
  assert.equal(hasValidImageSignature(pngBytes, 'image/jpeg'), false);

  const validDataUri = `data:image/png;base64,${pngBytes.toString('base64')}`;
  assert.equal(validateAvatarDataUri(validDataUri).valid, true);
  const spoofedUri = `data:image/jpeg;base64,${pngBytes.toString('base64')}`;
  assert.equal(validateAvatarDataUri(spoofedUri).valid, false);
});

test('storage generates safe object key and reports fallback when GCS_BUCKET unset', () => {
  const key = generateSafeObjectKey({ folder: 'avatars', ownerId: '../bad/user!', mimeType: 'image/webp' });
  assert.equal(isSafeObjectKey(key), true);
  assert.ok(key.endsWith('.webp'));

  const unconfigured = new ObjectStorageService({});
  const policy = unconfigured.getUploadPolicy({ folder: 'avatars', ownerId: 'u1', mimeType: 'image/png' });
  assert.equal(policy.configured, false);
  assert.equal(policy.provider, 'local-inline-fallback');
});

test('payments enforces authoritative teacher pricing and idempotency keys', () => {
  const hannahPlan = resolveAuthoritativeTeacherPlan('teacher_de_hannah');
  assert.equal(hannahPlan.amountInr, 1);
  assert.equal(hannahPlan.amountMinor, 100);

  const regularPlan = resolveAuthoritativeTeacherPlan('t_elena_rodriguez');
  assert.equal(regularPlan.amountInr, 999);
  assert.equal(regularPlan.amountMinor, 99900);

  const k1 = derivePaymentIdempotencyKey({ userId: 'u1', teacherId: 't1', paymentRef: 'REF123' });
  const k2 = derivePaymentIdempotencyKey({ userId: 'u1', teacherId: 't1', paymentRef: 'REF123' });
  assert.equal(k1, k2);

  const hdr = derivePaymentIdempotencyKey({ headerKey: 'idem-abc-1', userId: 'u1', teacherId: 't1', paymentRef: 'R' });
  assert.equal(hdr, 'hdr:idem-abc-1');
});

test('verifyPaymentWebhook fails closed when secret is unset', () => {
  const res = verifyPaymentWebhook({ rawBody: '{}', signatureHeader: 'abc', secret: undefined });
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.status, 503);
});

test('isSubscriptionCurrentlyActive checks status and expiry accurately', () => {
  const now = 1_700_000_000_000;
  assert.equal(isSubscriptionCurrentlyActive({ status: 'active', currentPeriodEnd: now + 60000, now }), true);
  assert.equal(isSubscriptionCurrentlyActive({ status: 'active', currentPeriodEnd: now - 1, now }), false);
  assert.equal(isSubscriptionCurrentlyActive({ status: 'cancelled', currentPeriodEnd: now + 60000, now }), false);
});

test('aiGateway builds deterministic SHA-256 cache keys and detects transient errors', () => {
  const a = buildAiCacheKey('analyze', { text: 'hallo', lang: 'de' });
  const b = buildAiCacheKey('analyze', { lang: 'de', text: 'hallo' });
  assert.equal(a, b);
  assert.equal(isTransientAiError({ status: 429 }), true);
  assert.equal(isTransientAiError({ status: 503 }), true);
  assert.equal(isTransientAiError({ status: 400 }), false);
});

test('realtimeBroker deduplicates messages and enforces socket rate limit with memory fallback', async () => {
  const redis = new RedisService(undefined);
  const broker = new RealtimeBroker(redis, 'inst-1');
  assert.equal(redis.getStatus().mode, 'memory-fallback');

  assert.equal(broker.isDuplicateMessage('room1:msg1'), false);
  assert.equal(broker.isDuplicateMessage('room1:msg1'), true);

  assert.equal(broker.allowSocketMessage('sockA', 2), true);
  assert.equal(broker.allowSocketMessage('sockA', 2), true);
  assert.equal(broker.allowSocketMessage('sockA', 2), false);

  const cfg = loadRuntimeConfig();
  const ice = buildIceServersConfig(cfg);
  assert.ok(ice.iceServers.length >= 1);
  await redis.close();
});

test('RedisService fails closed in production when REDIS_URL is missing', async () => {
  const redis = new RedisService(undefined, { requireInProduction: true });
  const status = redis.getStatus();
  assert.equal(status.mode, 'unavailable-required');
  assert.equal(status.healthy, false);
  assert.equal(status.requiredInProduction, true);
  assert.equal(status.lastErrorCode, 'REDIS_URL_MISSING');
  await redis.close();
});

test('buildEphemeralTurnCredentials generates valid coturn HMAC-SHA1 credentials', () => {
  const secret = 'coturn-test-shared-secret';
  const creds = buildEphemeralTurnCredentials({
    sharedSecret: secret,
    userId: 'usr_alice!@#',
    ttlSeconds: 1800,
    nowSeconds: 1_700_000_000,
  });
  assert.equal(creds.expiresAtSeconds, 1_700_001_800);
  assert.equal(creds.username, '1700001800:usr_alice');
  const expected = crypto.createHmac('sha1', secret).update(creds.username).digest('base64');
  assert.equal(creds.credential, expected);

  const cfg = {
    ...loadRuntimeConfig(),
    turnUrls: ['turn:turn.example.com:3478?transport=udp'],
    turnSharedSecret: secret,
    turnCredentialTtlSeconds: 1800,
  };
  const ice = buildIceServersConfig(cfg, 'usr_alice');
  assert.equal(ice.turnConfigured, true);
  assert.equal(ice.turnMode, 'ephemeral-hmac');
  assert.equal(ice.iceServers.length, 2);
});

test('estimateAiCostMicroUsd and daily AI budget enforce user and global ceilings', async () => {
  assert.equal(estimateAiCostMicroUsd(1000, 1000, 150), 300);
  const redis = new RedisService(undefined);
  const gateway = new AiGatewayService(redis, 60, {
    userDailyLimit: 2,
    globalDailyLimit: 3,
    estimatedMicroUsdPer1kChars: 150,
  });

  const u1a = await gateway.checkAndConsumeDailyBudget('userA');
  const u1b = await gateway.checkAndConsumeDailyBudget('userA');
  const u1c = await gateway.checkAndConsumeDailyBudget('userA');
  assert.equal(u1a.allowed, true);
  assert.equal(u1b.allowed, true);
  assert.equal(u1c.allowed, false);
  assert.equal(u1c.reason, 'user_daily_limit');

  const u2 = await gateway.checkAndConsumeDailyBudget('userB');
  assert.equal(u2.allowed, false);
  assert.equal(u2.reason, 'global_daily_limit');
  await redis.close();
});

test('formatPrometheusMetrics outputs valid Prometheus exposition text', () => {
  const output = formatPrometheusMetrics({
    connectedSockets: 4,
    activeRooms: 2,
    activeUsers: 7,
    dbPoolTotal: 3,
    dbPoolIdle: 2,
    dbPoolWaiting: 0,
    dbSlowQueries: 1,
    dbQueriesTotal: 42,
    redisHealthy: false,
    jobsEnqueued: 5,
    jobsCompleted: 4,
    jobsFailed: 1,
  });
  assert.ok(output.includes('lernwelt_ws_connected_sockets 4'));
  assert.ok(output.includes('lernwelt_db_slow_queries_total 1'));
  assert.ok(output.includes('lernwelt_redis_healthy 0'));
  assert.ok(output.includes('lernwelt_jobs_failed_total 1'));
});

test('ServerAuthManager refuses demo seeding and hardcoded password in production', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevDemoPass = process.env.DEMO_ACCOUNT_PASSWORD;
  process.env.NODE_ENV = 'production';
  process.env.DEMO_ACCOUNT_PASSWORD = 'TempDevPassword123!';
  try {
    const auth = new ServerAuthManager({ persistFilePath: null, seedDemoAccount: true });
    assert.equal(auth.getAccountByEmail('alex.rivera@lernwelt.io'), null);
    const login = auth.loginDirectly({
      email: 'alex.rivera@lernwelt.io',
      password: 'TempDevPassword123!',
    });
    assert.equal(login.ok, false);
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (prevDemoPass === undefined) delete process.env.DEMO_ACCOUNT_PASSWORD;
    else process.env.DEMO_ACCOUNT_PASSWORD = prevDemoPass;
  }
});
