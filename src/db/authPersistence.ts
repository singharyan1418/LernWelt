import crypto from 'node:crypto';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured, trackDbQuery } from './index.ts';
import {
  aiUsageDaily,
  authSessions,
  backgroundJobs,
  otpChallenges,
  storedFiles,
} from './schema.ts';

export function hashSecretToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function hashOtpCode(challengeId: string, otp: string): string {
  const pepper = process.env.OTP_HASH_PEPPER || process.env.SQL_PASSWORD || 'lernwelt-otp-pepper';
  return crypto.createHmac('sha256', pepper).update(`${challengeId}:${otp}`).digest('hex');
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * -------------------------------------------------------------------------
 * Shared Session Store (PostgreSQL — survives restarts & Cloud Run scale-out)
 * -------------------------------------------------------------------------
 */
export async function createSharedSessionInDb(params: {
  rawToken: string;
  userId: string;
  email: string;
  role?: string;
  ttlMs?: number;
}): Promise<Date> {
  const expiresAt = new Date(Date.now() + (params.ttlMs || SESSION_TTL_MS));
  if (!isDatabaseConfigured()) return expiresAt;
  const tokenHash = hashSecretToken(params.rawToken);
  await trackDbQuery('auth_sessions.insert', () =>
    db
      .insert(authSessions)
      .values({
        tokenHash,
        userId: params.userId,
        email: params.email.toLowerCase(),
        role: params.role || 'learner',
        expiresAt,
      })
      .onConflictDoNothing()
  );
  return expiresAt;
}

export async function lookupSharedSessionInDb(rawToken: string): Promise<{
  userId: string;
  email: string;
  role: string;
  expiresAt: Date;
} | null> {
  if (!isDatabaseConfigured() || !rawToken) return null;
  const tokenHash = hashSecretToken(rawToken);
  const now = new Date();
  const rows = await trackDbQuery('auth_sessions.select', () =>
    db
      .select({
        userId: authSessions.userId,
        email: authSessions.email,
        role: authSessions.role,
        expiresAt: authSessions.expiresAt,
      })
      .from(authSessions)
      .where(
        and(
          eq(authSessions.tokenHash, tokenHash),
          isNull(authSessions.revokedAt),
          gt(authSessions.expiresAt, now)
        )
      )
      .limit(1)
  );
  return rows[0] || null;
}

export async function revokeSharedSessionInDb(rawToken: string): Promise<void> {
  if (!isDatabaseConfigured() || !rawToken) return;
  const tokenHash = hashSecretToken(rawToken);
  await trackDbQuery('auth_sessions.revoke', () =>
    db
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(eq(authSessions.tokenHash, tokenHash))
  );
}

export async function purgeExpiredAuthArtifactsInDb(): Promise<{
  sessionsDeleted: number;
  otpsDeleted: number;
}> {
  if (!isDatabaseConfigured()) return { sessionsDeleted: 0, otpsDeleted: 0 };
  const now = new Date();
  const sessions = await db
    .delete(authSessions)
    .where(lt(authSessions.expiresAt, now))
    .returning({ id: authSessions.id });
  const otps = await db
    .delete(otpChallenges)
    .where(lt(otpChallenges.expiresAt, now))
    .returning({ challengeId: otpChallenges.challengeId });
  return { sessionsDeleted: sessions.length, otpsDeleted: otps.length };
}

/**
 * -------------------------------------------------------------------------
 * Shared Expiring OTP Challenge Store
 * -------------------------------------------------------------------------
 */
export async function saveOtpChallengeInDb(params: {
  challengeId: string;
  email: string;
  name: string;
  nativeLanguage?: string;
  bio?: string;
  otpCode: string;
  purpose: string;
  profileUserId?: string;
  targetLanguageCode: string;
  level: string;
  accountExisted: boolean;
  maxAttempts: number;
  expiresAt: number;
}): Promise<void> {
  if (!isDatabaseConfigured()) return;
  await trackDbQuery('otp_challenges.upsert', () =>
    db
      .insert(otpChallenges)
      .values({
        challengeId: params.challengeId,
        email: params.email.toLowerCase(),
        name: params.name,
        nativeLanguage: params.nativeLanguage || null,
        bio: params.bio || null,
        otpHash: hashOtpCode(params.challengeId, params.otpCode),
        purpose: params.purpose,
        profileUserId: params.profileUserId || null,
        targetLanguageCode: params.targetLanguageCode,
        level: params.level,
        accountExisted: params.accountExisted,
        attempts: 0,
        maxAttempts: params.maxAttempts,
        expiresAt: new Date(params.expiresAt),
      })
      .onConflictDoUpdate({
        target: otpChallenges.challengeId,
        set: {
          otpHash: hashOtpCode(params.challengeId, params.otpCode),
          attempts: 0,
          expiresAt: new Date(params.expiresAt),
        },
      })
  );
}

export async function consumeOtpChallengeInDb(params: {
  challengeId: string;
  email: string;
  otpCode: string;
}): Promise<{ status: 'verified' | 'invalid' | 'expired' | 'locked' | 'missing' }> {
  if (!isDatabaseConfigured()) return { status: 'missing' };
  const now = new Date();
  const rows = await db
    .select()
    .from(otpChallenges)
    .where(
      and(
        eq(otpChallenges.challengeId, params.challengeId),
        eq(otpChallenges.email, params.email.toLowerCase()),
        isNull(otpChallenges.consumedAt)
      )
    )
    .limit(1);

  const row = rows[0];
  if (!row) return { status: 'missing' };
  if (row.expiresAt.getTime() < now.getTime()) return { status: 'expired' };
  if (row.attempts >= row.maxAttempts) return { status: 'locked' };

  const expected = Buffer.from(row.otpHash, 'hex');
  const candidate = Buffer.from(hashOtpCode(params.challengeId, params.otpCode), 'hex');
  const match = expected.length === candidate.length && crypto.timingSafeEqual(expected, candidate);

  if (!match) {
    await db
      .update(otpChallenges)
      .set({ attempts: sql`${otpChallenges.attempts} + 1` })
      .where(eq(otpChallenges.challengeId, params.challengeId));
    return { status: 'invalid' };
  }

  await db
    .update(otpChallenges)
    .set({ consumedAt: now })
    .where(eq(otpChallenges.challengeId, params.challengeId));
  return { status: 'verified' };
}

/**
 * -------------------------------------------------------------------------
 * Stored Files Metadata (GCS Object Registry)
 * -------------------------------------------------------------------------
 */
export async function insertStoredFileInDb(params: {
  id: string;
  ownerUserId: string;
  bucket: string;
  objectKey: string;
  folder: string;
  mimeType: string;
  sizeBytes: number;
  visibility?: 'private' | 'public';
}): Promise<void> {
  if (!isDatabaseConfigured()) return;
  await db.insert(storedFiles).values({
    id: params.id,
    ownerUserId: params.ownerUserId,
    bucket: params.bucket,
    objectKey: params.objectKey,
    folder: params.folder,
    mimeType: params.mimeType,
    sizeBytes: params.sizeBytes,
    visibility: params.visibility || 'private',
    status: 'active',
  });
}

export async function getStoredFileById(fileId: string) {
  if (!isDatabaseConfigured()) return null;
  const rows = await db
    .select()
    .from(storedFiles)
    .where(and(eq(storedFiles.id, fileId), eq(storedFiles.status, 'active')))
    .limit(1);
  return rows[0] || null;
}

export async function markStoredFileDeleted(fileId: string): Promise<void> {
  if (!isDatabaseConfigured()) return;
  await db
    .update(storedFiles)
    .set({ status: 'deleted', deletedAt: new Date() })
    .where(eq(storedFiles.id, fileId));
}

/**
 * -------------------------------------------------------------------------
 * Background Job Audit Ledger
 * -------------------------------------------------------------------------
 */
export async function recordBackgroundJobInDb(params: {
  id: string;
  queueName: string;
  jobName: string;
  status: 'queued' | 'active' | 'completed' | 'failed';
  attempts?: number;
  payloadSummary?: Record<string, unknown>;
  lastError?: string | null;
}): Promise<void> {
  if (!isDatabaseConfigured()) return;
  try {
    await db
      .insert(backgroundJobs)
      .values({
        id: params.id,
        queueName: params.queueName,
        jobName: params.jobName,
        status: params.status,
        attempts: params.attempts || 0,
        payloadSummary: params.payloadSummary || null,
        lastError: params.lastError || null,
        completedAt: params.status === 'completed' ? new Date() : null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: backgroundJobs.id,
        set: {
          status: params.status,
          attempts: params.attempts || 0,
          lastError: params.lastError || null,
          completedAt: params.status === 'completed' ? new Date() : null,
          updatedAt: new Date(),
        },
      });
  } catch {
    // Audit logging must not crash job workers
  }
}

/**
 * -------------------------------------------------------------------------
 * AI Daily Usage & Cost Control Ledger
 * -------------------------------------------------------------------------
 */
export function getUtcDateKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export async function incrementAiDailyUsageInDb(params: {
  scopeKey: string;
  promptChars: number;
  responseChars: number;
  estimatedCostMicroUsd: number;
}): Promise<void> {
  if (!isDatabaseConfigured()) return;
  const usageDate = getUtcDateKey();
  try {
    await db
      .insert(aiUsageDaily)
      .values({
        usageDate,
        scopeKey: params.scopeKey,
        requestCount: 1,
        promptChars: params.promptChars,
        responseChars: params.responseChars,
        estimatedCostMicroUsd: params.estimatedCostMicroUsd,
      })
      .onConflictDoUpdate({
        target: [aiUsageDaily.usageDate, aiUsageDaily.scopeKey],
        set: {
          requestCount: sql`${aiUsageDaily.requestCount} + 1`,
          promptChars: sql`${aiUsageDaily.promptChars} + ${params.promptChars}`,
          responseChars: sql`${aiUsageDaily.responseChars} + ${params.responseChars}`,
          estimatedCostMicroUsd: sql`${aiUsageDaily.estimatedCostMicroUsd} + ${params.estimatedCostMicroUsd}`,
          updatedAt: new Date(),
        },
      });
  } catch {
    // Non-fatal rollup update
  }
}
