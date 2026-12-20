import crypto from 'node:crypto';
import { getTeacherMonthlyPriceInr } from '../../services/teacherAccessService.ts';
import { verifyHmacSignature } from './security.ts';

export interface ServerPlanDefinition {
  id: string;
  name: string;
  teacherId: string | null;
  amountInr: number;
  amountMinor: number;
  currency: 'INR';
  billingPeriodDays: number;
}

/**
 * Server-authoritative pricing resolver. Never trusts client-supplied amounts.
 */
export function resolveAuthoritativeTeacherPlan(teacherId: string): ServerPlanDefinition {
  const cleanTeacherId = teacherId.trim();
  const amountInr = getTeacherMonthlyPriceInr(cleanTeacherId);
  return {
    id: cleanTeacherId === 'teacher_de_hannah'
      ? 'teacher_pass_teacher_de_hannah'
      : 'teacher_pass_default',
    name:
      cleanTeacherId === 'teacher_de_hannah'
        ? 'Dr. Hannah Lindner Monthly Pass'
        : 'Personal Teacher Monthly Pass',
    teacherId: cleanTeacherId,
    amountInr,
    amountMinor: amountInr * 100,
    currency: 'INR',
    billingPeriodDays: 30,
  };
}

export function derivePaymentIdempotencyKey(params: {
  headerKey?: string | null;
  userId: string;
  teacherId: string;
  paymentRef: string;
}): string {
  const cleanHeader = (params.headerKey || '').trim().slice(0, 128);
  if (cleanHeader && /^[a-zA-Z0-9._:-]+$/.test(cleanHeader)) {
    return `hdr:${cleanHeader}`;
  }
  const digest = crypto
    .createHash('sha256')
    .update(`${params.userId}:${params.teacherId}:${params.paymentRef}`)
    .digest('hex')
    .slice(0, 32);
  return `pay:${digest}`;
}

export type WebhookVerificationResult =
  | { ok: true; event: string; paymentId?: string; orderId?: string; status?: string }
  | { ok: false; status: number; error: string };

/**
 * Provider-independent payment webhook verifier (HMAC-SHA256).
 * Fails closed with 503 if PAYMENT_WEBHOOK_SECRET is not configured,
 * and 401 if signature verification fails.
 */
export function verifyPaymentWebhook(params: {
  rawBody: string;
  signatureHeader: string | undefined;
  secret: string | undefined;
}): WebhookVerificationResult {
  if (!params.secret) {
    return {
      ok: false,
      status: 503,
      error: 'Payment webhook secret is not configured on the server.',
    };
  }
  const valid = verifyHmacSignature({
    rawPayload: params.rawBody,
    signatureHeader: params.signatureHeader,
    secret: params.secret,
  });
  if (!valid) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid webhook signature.',
    };
  }
  try {
    const parsed = JSON.parse(params.rawBody);
    return {
      ok: true,
      event: String(parsed?.event || parsed?.type || 'unknown'),
      paymentId: parsed?.paymentId ? String(parsed.paymentId) : undefined,
      orderId: parsed?.orderId ? String(parsed.orderId) : undefined,
      status: parsed?.status ? String(parsed.status) : undefined,
    };
  } catch {
    return { ok: false, status: 400, error: 'Malformed webhook JSON payload.' };
  }
}

export function isSubscriptionCurrentlyActive(params: {
  status: string;
  currentPeriodEnd: Date | number | string;
  now?: number;
}): boolean {
  if (params.status !== 'active') return false;
  const endMs =
    params.currentPeriodEnd instanceof Date
      ? params.currentPeriodEnd.getTime()
      : new Date(params.currentPeriodEnd).getTime();
  return Number.isFinite(endMs) && endMs > (params.now ?? Date.now());
}
