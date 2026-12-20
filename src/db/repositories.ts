import { and, desc, eq, gt, lt, or, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from './index.ts';
import { withDbRetry } from './errors.ts';
import {
  aiLearningHistory,
  callSessions,
  drillHistoryEntries,
  friendships,
  learnerAccounts,
  learningActivities,
  messages,
  moderationReports,
  notifications,
  paymentTransactions,
  roomMemberships,
  rooms,
  subscriptionPlans,
  subscriptions,
  teacherAccessPasses,
  teacherApplications,
  teacherBookings,
  userPresence,
  userVerifications,
} from './schema.ts';
import type { TeacherAccessPass } from '../types/index.ts';
import type { StoredAccountRecord } from '../services/serverAuthStore.ts';
import type { TeacherApplicationRecord } from '../services/personalTeacherService.ts';

function dbReady(): boolean {
  return isDatabaseConfigured();
}

function safeTimestamp(value: number | string | Date | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * -------------------------------------------------------------------------
 * Learner Accounts & Verifications
 * -------------------------------------------------------------------------
 */
export async function upsertLearnerAccountInDb(acc: StoredAccountRecord): Promise<void> {
  if (!dbReady()) return;
  await withDbRetry(() =>
    db
      .insert(learnerAccounts)
      .values({
        userId: acc.userId,
        email: acc.email.toLowerCase(),
        name: acc.name,
        nativeLanguage: acc.nativeLanguage || 'English',
        bio: acc.bio || null,
        country: acc.country || null,
        timezone: acc.timezone || null,
        avatarUrl: acc.avatarUrl && acc.avatarUrl.length <= 2048 ? acc.avatarUrl : null,
        passwordSalt: acc.passwordSalt,
        passwordHash: acc.passwordHash,
        verifiedId: acc.verifiedId,
        isVerified: Boolean(acc.isVerified),
        targetLanguageCode: acc.targetLanguageCode || 'de',
        level: acc.level || 'B1',
        targetLanguages: acc.targetLanguages || null,
        learningStats: acc.learningStats || null,
        lastVerifiedAt: safeTimestamp(acc.lastVerifiedAt),
        createdAt: safeTimestamp(acc.createdAt) || new Date(),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: learnerAccounts.userId,
        set: {
          email: acc.email.toLowerCase(),
          name: acc.name,
          nativeLanguage: acc.nativeLanguage || 'English',
          bio: acc.bio || null,
          country: acc.country || null,
          timezone: acc.timezone || null,
          avatarUrl: acc.avatarUrl && acc.avatarUrl.length <= 2048 ? acc.avatarUrl : null,
          passwordSalt: acc.passwordSalt,
          passwordHash: acc.passwordHash,
          isVerified: Boolean(acc.isVerified),
          targetLanguageCode: acc.targetLanguageCode || 'de',
          level: acc.level || 'B1',
          targetLanguages: acc.targetLanguages || null,
          learningStats: acc.learningStats || null,
          lastVerifiedAt: safeTimestamp(acc.lastVerifiedAt),
          updatedAt: new Date(),
        },
      })
  );

  if (acc.isVerified && acc.verifiedId) {
    await db
      .insert(userVerifications)
      .values({
        userId: acc.userId,
        email: acc.email.toLowerCase(),
        verifiedBadgeId: acc.verifiedId,
        verificationMethod: 'email_otp',
        status: 'verified',
        verifiedAt: safeTimestamp(acc.lastVerifiedAt) || new Date(),
      })
      .onConflictDoNothing();
  }
}

export async function listLearnerAccountsFromDb(limit: number = 500): Promise<StoredAccountRecord[]> {
  if (!dbReady()) return [];
  const rows = await db
    .select()
    .from(learnerAccounts)
    .orderBy(desc(learnerAccounts.updatedAt))
    .limit(Math.min(Math.max(1, limit), 2000));

  return rows.map((r) => ({
    userId: r.userId,
    email: r.email,
    name: r.name,
    nativeLanguage: r.nativeLanguage || undefined,
    bio: r.bio || undefined,
    country: r.country || undefined,
    timezone: r.timezone || undefined,
    avatarUrl: r.avatarUrl || undefined,
    passwordSalt: r.passwordSalt,
    passwordHash: r.passwordHash,
    verifiedId: r.verifiedId,
    isVerified: r.isVerified,
    targetLanguageCode: r.targetLanguageCode,
    level: r.level,
    targetLanguages: r.targetLanguages || undefined,
    learningStats: (r.learningStats as Record<string, any>) || undefined,
    createdAt: r.createdAt.getTime(),
    lastVerifiedAt: r.lastVerifiedAt ? r.lastVerifiedAt.getTime() : null,
  }));
}

/**
 * -------------------------------------------------------------------------
 * Rooms, Memberships & Paginated Messages
 * -------------------------------------------------------------------------
 */
export async function upsertRoomInDb(room: Record<string, any>): Promise<void> {
  if (!dbReady() || !room?.id) return;
  await withDbRetry(() =>
    db
      .insert(rooms)
      .values({
        id: String(room.id),
        joinCode: room.joinCode ? String(room.joinCode) : null,
        title: String(room.title || room.name || 'Language Room'),
        topic: room.topic ? String(room.topic) : null,
        language: String(room.language || 'English'),
        level: String(room.level || 'All Levels'),
        roomType: room.teacherId ? 'teacher' : room.isPrivate ? 'private' : 'community',
        hostUserId: room.hostId ? String(room.hostId) : null,
        hostName: room.hostName ? String(room.hostName) : null,
        isPrivate: Boolean(room.isPrivate),
        isHiddenFromDirectory: Boolean(room.isHiddenFromDirectory),
        maxParticipants: Math.min(100, Math.max(2, Number(room.maxParticipants) || 12)),
        teacherId: room.teacherId ? String(room.teacherId) : null,
        payload: room,
        isActive: true,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: rooms.id,
        set: {
          title: String(room.title || room.name || 'Language Room'),
          topic: room.topic ? String(room.topic) : null,
          language: String(room.language || 'English'),
          level: String(room.level || 'All Levels'),
          isPrivate: Boolean(room.isPrivate),
          isHiddenFromDirectory: Boolean(room.isHiddenFromDirectory),
          payload: room,
          isActive: true,
          updatedAt: new Date(),
        },
      })
  );
}

export async function listRoomsFromDb(limit: number = 200): Promise<Array<Record<string, any>>> {
  if (!dbReady()) return [];
  const rows = await db
    .select()
    .from(rooms)
    .where(eq(rooms.isActive, true))
    .orderBy(desc(rooms.updatedAt))
    .limit(Math.min(Math.max(1, limit), 500));
  return rows.map((r) => (r.payload && typeof r.payload === 'object' ? r.payload : { id: r.id, title: r.title }));
}

export async function upsertRoomMembershipInDb(params: {
  roomId: string;
  userId: string;
  role?: string;
  status?: 'active' | 'left' | 'banned';
}): Promise<void> {
  if (!dbReady()) return;
  const existingRoom = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, params.roomId)).limit(1);
  if (existingRoom.length === 0) return;
  await db
    .insert(roomMemberships)
    .values({
      roomId: params.roomId,
      userId: params.userId,
      role: params.role || 'participant',
      status: params.status || 'active',
      leftAt: params.status === 'left' ? new Date() : null,
    })
    .onConflictDoUpdate({
      target: [roomMemberships.roomId, roomMemberships.userId],
      set: {
        status: params.status || 'active',
        leftAt: params.status === 'left' ? new Date() : null,
      },
    });
}

export async function insertMessageInDb(msg: {
  id: string;
  roomId?: string | null;
  conversationId?: string | null;
  senderId: string;
  senderName: string;
  senderAvatarUrl?: string | null;
  content: string;
  messageType?: string;
  clientMessageId?: string | null;
  metadata?: Record<string, unknown> | null;
  timestamp?: number;
}): Promise<boolean> {
  if (!dbReady()) return false;
  const createdAt = safeTimestamp(msg.timestamp) || new Date();
  const inserted = await db
    .insert(messages)
    .values({
      id: msg.id,
      roomId: msg.roomId || null,
      conversationId: msg.conversationId || null,
      senderId: msg.senderId,
      senderName: msg.senderName,
      senderAvatarUrl:
        msg.senderAvatarUrl && msg.senderAvatarUrl.length <= 2048 ? msg.senderAvatarUrl : null,
      content: msg.content,
      messageType: msg.messageType || 'text',
      clientMessageId: msg.clientMessageId || null,
      metadata: msg.metadata || null,
      createdAt,
    })
    .onConflictDoNothing()
    .returning({ id: messages.id });
  return inserted.length > 0;
}

export async function listRoomMessagesPaginated(params: {
  roomId: string;
  limit?: number;
  beforeTimestamp?: number;
}): Promise<Array<Record<string, any>>> {
  if (!dbReady()) return [];
  const limit = Math.min(Math.max(1, params.limit || 100), 250);
  const conditions = [eq(messages.roomId, params.roomId)];
  if (params.beforeTimestamp && Number.isFinite(params.beforeTimestamp)) {
    conditions.push(lt(messages.createdAt, new Date(params.beforeTimestamp)));
  }

  const rows = await db
    .select()
    .from(messages)
    .where(and(...conditions))
    .orderBy(desc(messages.createdAt))
    .limit(limit);

  return rows.reverse().map((r) => ({
    id: r.id,
    roomId: r.roomId,
    senderId: r.senderId,
    senderName: r.senderName,
    senderAvatarUrl: r.senderAvatarUrl || undefined,
    text: r.content,
    content: r.content,
    type: r.messageType,
    timestamp: r.createdAt.getTime(),
    metadata: r.metadata || undefined,
  }));
}

/**
 * -------------------------------------------------------------------------
 * Presence & Call Session Metadata
 * -------------------------------------------------------------------------
 */
export async function upsertUserPresenceInDb(p: {
  userId: string;
  displayName: string;
  status: 'online' | 'in_room' | 'away' | 'offline';
  device: string;
  currentRoomId?: string | null;
  learningLanguage?: string | null;
  nativeLanguage?: string | null;
  country?: string | null;
  isVerified?: boolean;
}): Promise<void> {
  if (!dbReady()) return;
  await db
    .insert(userPresence)
    .values({
      userId: p.userId,
      displayName: p.displayName,
      status: p.status,
      device: p.device,
      currentRoomId: p.currentRoomId || null,
      learningLanguage: p.learningLanguage || null,
      nativeLanguage: p.nativeLanguage || null,
      country: p.country || null,
      isVerified: Boolean(p.isVerified),
      lastSeenAt: new Date(),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: userPresence.userId,
      set: {
        displayName: p.displayName,
        status: p.status,
        device: p.device,
        currentRoomId: p.currentRoomId || null,
        learningLanguage: p.learningLanguage || null,
        nativeLanguage: p.nativeLanguage || null,
        country: p.country || null,
        isVerified: Boolean(p.isVerified),
        lastSeenAt: new Date(),
        updatedAt: new Date(),
      },
    });
}

export async function recordCallSessionEvent(params: {
  id: string;
  roomId: string;
  initiatorUserId: string;
  callType?: string;
  status: 'ringing' | 'active' | 'ended' | 'missed' | 'failed';
  participantCountPeak?: number;
  durationSeconds?: number;
}): Promise<void> {
  if (!dbReady()) return;
  await db
    .insert(callSessions)
    .values({
      id: params.id,
      roomId: params.roomId,
      initiatorUserId: params.initiatorUserId,
      callType: params.callType || 'video',
      status: params.status,
      participantCountPeak: params.participantCountPeak || 1,
      startedAt: new Date(),
      endedAt: params.status === 'ended' ? new Date() : null,
      durationSeconds: params.durationSeconds ?? null,
    })
    .onConflictDoUpdate({
      target: callSessions.id,
      set: {
        status: params.status,
        participantCountPeak: sql`GREATEST(${callSessions.participantCountPeak}, ${params.participantCountPeak || 1})`,
        endedAt: params.status === 'ended' ? new Date() : null,
        durationSeconds: params.durationSeconds ?? null,
      },
    });
}

/**
 * -------------------------------------------------------------------------
 * Teacher Passes, Applications & Bookings
 * -------------------------------------------------------------------------
 */
export async function upsertTeacherPassInDb(ownerKey: string, pass: TeacherAccessPass): Promise<void> {
  if (!dbReady()) return;
  await withDbRetry(() =>
    db
      .insert(teacherAccessPasses)
      .values({
        id: pass.id,
        ownerKey,
        userId: pass.userId || ownerKey,
        userEmail: (pass.userEmail || '').toLowerCase(),
        teacherId: pass.teacherId,
        teacherName: pass.teacherName || null,
        amountInr: pass.amountInr,
        currency: pass.currency || 'INR',
        paymentMethod: pass.paymentMethod,
        paymentRef: pass.paymentSummary || pass.id,
        purchasedAt: new Date(pass.paidAt),
        expiresAt: new Date(pass.expiresAt),
        status: 'active',
      })
      .onConflictDoUpdate({
        target: teacherAccessPasses.id,
        set: {
          expiresAt: new Date(pass.expiresAt),
          status: 'active',
        },
      })
  );
}

export async function listTeacherPassesFromDb(limit: number = 1000): Promise<
  Array<{ ownerKey: string; pass: TeacherAccessPass }>
> {
  if (!dbReady()) return [];
  const rows = await db
    .select()
    .from(teacherAccessPasses)
    .orderBy(desc(teacherAccessPasses.purchasedAt))
    .limit(Math.min(Math.max(1, limit), 5000));

  return rows.map((r) => ({
    ownerKey: r.ownerKey,
    pass: {
      id: r.id,
      userId: r.userId,
      userEmail: r.userEmail,
      teacherId: r.teacherId,
      teacherName: r.teacherName || undefined,
      amountInr: r.amountInr,
      currency: 'INR',
      paymentMethod: 'qr',
      paymentSummary: r.paymentRef || 'QR / UPI',
      paidAt: r.purchasedAt.getTime(),
      expiresAt: r.expiresAt.getTime(),
    },
  }));
}

export async function upsertTeacherApplicationInDb(record: TeacherApplicationRecord): Promise<void> {
  if (!dbReady()) return;
  await withDbRetry(() =>
    db
      .insert(teacherApplications)
      .values({
        id: record.id,
        applicantName: record.name,
        applicantEmail: record.applicantEmail.toLowerCase(),
        status: record.status || 'pending_review',
        payload: record as unknown as Record<string, unknown>,
        submittedAt: safeTimestamp(record.submittedAt) || new Date(),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: teacherApplications.id,
        set: {
          status: record.status || 'pending_review',
          payload: record as unknown as Record<string, unknown>,
          updatedAt: new Date(),
        },
      })
  );
}

export async function listTeacherApplicationsFromDb(limit: number = 200): Promise<TeacherApplicationRecord[]> {
  if (!dbReady()) return [];
  const rows = await db
    .select()
    .from(teacherApplications)
    .orderBy(desc(teacherApplications.submittedAt))
    .limit(Math.min(Math.max(1, limit), 500));
  return rows.map((r) => r.payload as unknown as TeacherApplicationRecord);
}

export async function upsertTeacherBookingInDb(booking: Record<string, any>): Promise<void> {
  if (!dbReady() || !booking?.id) return;
  await withDbRetry(() =>
    db
      .insert(teacherBookings)
      .values({
        id: String(booking.id),
        teacherId: String(booking.teacherId || ''),
        studentId: String(booking.studentId || ''),
        studentEmail: booking.studentEmail ? String(booking.studentEmail).toLowerCase() : null,
        status: String(booking.status || 'confirmed'),
        scheduledFor: safeTimestamp(booking.scheduledFor || booking.slotIso),
        payload: booking,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: teacherBookings.id,
        set: {
          status: String(booking.status || 'confirmed'),
          payload: booking,
          updatedAt: new Date(),
        },
      })
  );
}

export async function listTeacherBookingsFromDb(limit: number = 500): Promise<Array<Record<string, any>>> {
  if (!dbReady()) return [];
  const rows = await db
    .select()
    .from(teacherBookings)
    .orderBy(desc(teacherBookings.createdAt))
    .limit(Math.min(Math.max(1, limit), 1000));
  return rows.map((r) => r.payload);
}

/**
 * -------------------------------------------------------------------------
 * Subscription Plans, Subscriptions & Payment Transactions (Transactional)
 * -------------------------------------------------------------------------
 */
export async function ensureDefaultSubscriptionPlans(): Promise<void> {
  if (!dbReady()) return;
  const defaults = [
    {
      id: 'teacher_pass_default',
      name: 'Personal Teacher Monthly Pass',
      planType: 'teacher_monthly',
      teacherId: null,
      amountMinor: 99900,
      currency: 'INR',
      billingPeriodDays: 30,
      isActive: true,
    },
    {
      id: 'teacher_pass_teacher_de_hannah',
      name: 'Dr. Hannah Lindner Monthly Pass',
      planType: 'teacher_monthly',
      teacherId: 'teacher_de_hannah',
      amountMinor: 100,
      currency: 'INR',
      billingPeriodDays: 30,
      isActive: true,
    },
  ];
  for (const plan of defaults) {
    await db
      .insert(subscriptionPlans)
      .values(plan)
      .onConflictDoUpdate({
        target: subscriptionPlans.id,
        set: {
          name: plan.name,
          amountMinor: plan.amountMinor,
          billingPeriodDays: plan.billingPeriodDays,
          isActive: plan.isActive,
          updatedAt: new Date(),
        },
      });
  }
}

export async function listActiveSubscriptionPlans() {
  if (!dbReady()) return [];
  return db
    .select()
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.isActive, true))
    .orderBy(subscriptionPlans.amountMinor);
}

export async function recordPaymentAndSubscriptionTx(params: {
  transactionId: string;
  idempotencyKey: string;
  userId: string;
  userEmail: string;
  planId: string;
  teacherId?: string | null;
  provider: string;
  providerOrderId?: string | null;
  providerPaymentId?: string | null;
  paymentMethodLabel: string;
  amountMinor: number;
  currency: string;
  referenceCode: string;
  verifiedByWebhook: boolean;
  durationDays?: number;
  metadata?: Record<string, unknown>;
}): Promise<{ duplicate: boolean; transactionId: string; subscriptionId: string }> {
  if (!dbReady()) {
    return {
      duplicate: false,
      transactionId: params.transactionId,
      subscriptionId: `sub_${params.transactionId}`,
    };
  }

  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: paymentTransactions.id, subscriptionId: paymentTransactions.subscriptionId })
      .from(paymentTransactions)
      .where(eq(paymentTransactions.idempotencyKey, params.idempotencyKey))
      .limit(1);

    if (existing.length > 0) {
      return {
        duplicate: true,
        transactionId: existing[0].id,
        subscriptionId: existing[0].subscriptionId || '',
      };
    }

    const now = new Date();
    const end = new Date(now.getTime() + (params.durationDays || 30) * 24 * 60 * 60 * 1000);
    const subId = `sub_${params.transactionId}`;

    await tx
      .insert(subscriptionPlans)
      .values({
        id: params.planId,
        name: params.teacherId ? `Teacher Pass (${params.teacherId})` : 'Personal Teacher Monthly Pass',
        planType: 'teacher_monthly',
        teacherId: params.teacherId || null,
        amountMinor: params.amountMinor,
        currency: params.currency,
        billingPeriodDays: params.durationDays || 30,
        isActive: true,
      })
      .onConflictDoNothing();

    await tx.insert(subscriptions).values({
      id: subId,
      userId: params.userId,
      userEmail: params.userEmail.toLowerCase(),
      planId: params.planId,
      teacherId: params.teacherId || null,
      status: 'active',
      provider: params.provider,
      currentPeriodStart: now,
      currentPeriodEnd: end,
    });

    await tx.insert(paymentTransactions).values({
      id: params.transactionId,
      idempotencyKey: params.idempotencyKey,
      userId: params.userId,
      userEmail: params.userEmail.toLowerCase(),
      subscriptionId: subId,
      teacherId: params.teacherId || null,
      provider: params.provider,
      providerOrderId: params.providerOrderId || null,
      providerPaymentId: params.providerPaymentId || null,
      paymentMethodLabel: params.paymentMethodLabel,
      amountMinor: params.amountMinor,
      currency: params.currency,
      status: 'succeeded',
      referenceCode: params.referenceCode,
      verifiedByWebhook: params.verifiedByWebhook,
      metadata: params.metadata || null,
    });

    return { duplicate: false, transactionId: params.transactionId, subscriptionId: subId };
  });
}

export async function listUserSubscriptionsFromDb(userId: string, userEmail?: string) {
  if (!dbReady()) return [];
  const conds = [eq(subscriptions.userId, userId)];
  if (userEmail) {
    conds.push(eq(subscriptions.userEmail, userEmail.toLowerCase()));
  }
  return db
    .select()
    .from(subscriptions)
    .where(and(or(...conds), gt(subscriptions.currentPeriodEnd, new Date())))
    .orderBy(desc(subscriptions.currentPeriodEnd))
    .limit(50);
}

/**
 * -------------------------------------------------------------------------
 * AI Usage Metering, Drill History, Learning Activities
 * -------------------------------------------------------------------------
 */
export async function logAiUsageInDb(entry: {
  userId?: string | null;
  feature: string;
  modelUsed?: string | null;
  targetLanguage?: string | null;
  cefrLevel?: string | null;
  latencyMs?: number | null;
  cacheHit?: boolean;
  promptChars?: number;
  responseChars?: number;
  status: string;
}): Promise<void> {
  if (!dbReady()) return;
  try {
    await db.insert(aiLearningHistory).values({
      userId: entry.userId || null,
      feature: entry.feature,
      modelUsed: entry.modelUsed || null,
      targetLanguage: entry.targetLanguage || null,
      cefrLevel: entry.cefrLevel || null,
      latencyMs: entry.latencyMs ?? null,
      cacheHit: Boolean(entry.cacheHit),
      promptChars: entry.promptChars || 0,
      responseChars: entry.responseChars || 0,
      status: entry.status,
    });
  } catch {
    // Telemetry logging must never fail a user request
  }
}

export async function appendDrillHistoryInDb(
  language: string,
  entries: Array<{ normalizedKey: string; promptText: string }>
): Promise<void> {
  if (!dbReady() || entries.length === 0) return;
  const langKey = language.trim().toLowerCase();
  try {
    await db
      .insert(drillHistoryEntries)
      .values(
        entries.map((e) => ({
          language: langKey,
          normalizedKey: e.normalizedKey,
          promptText: e.promptText.slice(0, 600),
        }))
      )
      .onConflictDoNothing();
  } catch {
    // Non-fatal
  }
}

export async function listDrillHistoryFromDb(language: string, limit: number = 350): Promise<string[]> {
  if (!dbReady()) return [];
  const rows = await db
    .select({ promptText: drillHistoryEntries.promptText })
    .from(drillHistoryEntries)
    .where(eq(drillHistoryEntries.language, language.trim().toLowerCase()))
    .orderBy(desc(drillHistoryEntries.createdAt))
    .limit(Math.min(Math.max(1, limit), 500));
  return rows.map((r) => r.promptText);
}

export async function recordLearningActivity(params: {
  userId: string;
  activityType: string;
  targetLanguage: string;
  cefrLevel?: string;
  score?: number;
  durationSeconds?: number;
  xpEarned?: number;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  if (!dbReady()) return;
  await db.insert(learningActivities).values({
    userId: params.userId,
    activityType: params.activityType,
    targetLanguage: params.targetLanguage,
    cefrLevel: params.cefrLevel || null,
    score: params.score ?? null,
    durationSeconds: params.durationSeconds ?? null,
    xpEarned: params.xpEarned ?? 0,
    metadata: params.metadata || null,
  });
}

/**
 * -------------------------------------------------------------------------
 * Notifications, Friendships & Moderation Reports
 * -------------------------------------------------------------------------
 */
export async function createNotificationInDb(params: {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  actionUrl?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  if (!dbReady()) return;
  await db
    .insert(notifications)
    .values({
      id: params.id,
      userId: params.userId,
      type: params.type,
      title: params.title,
      body: params.body,
      actionUrl: params.actionUrl || null,
      metadata: params.metadata || null,
    })
    .onConflictDoNothing();
}

export async function listUserNotifications(userId: string, limit: number = 50) {
  if (!dbReady()) return [];
  return db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(Math.min(Math.max(1, limit), 100));
}

export async function markNotificationRead(id: string, userId: string): Promise<boolean> {
  if (!dbReady()) return false;
  const updated = await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.id, id), eq(notifications.userId, userId)))
    .returning({ id: notifications.id });
  return updated.length > 0;
}

export async function createModerationReportInDb(params: {
  id: string;
  reporterUserId: string;
  targetType: string;
  targetId: string;
  reason: string;
  details?: string;
}) {
  if (!dbReady()) return null;
  const [created] = await db
    .insert(moderationReports)
    .values({
      id: params.id,
      reporterUserId: params.reporterUserId,
      targetType: params.targetType,
      targetId: params.targetId,
      reason: params.reason,
      details: params.details || null,
      status: 'open',
    })
    .returning();
  return created;
}

export async function listFriendshipsForUser(userId: string) {
  if (!dbReady()) return [];
  return db
    .select()
    .from(friendships)
    .where(or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId)))
    .orderBy(desc(friendships.updatedAt))
    .limit(200);
}
