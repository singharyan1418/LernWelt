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
import { buildAiCacheKey, isTransientAiError } from './aiGateway.ts';
import { buildIceServersConfig, RealtimeBroker } from './realtimeBroker.ts';
import { RedisService } from './redis.ts';
import { loadRuntimeConfig } from '../config/env.ts';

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
