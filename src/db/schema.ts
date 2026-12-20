import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/**
 * 1. Core Users & Profiles (backward-compatible with existing columns)
 */
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    displayName: text('display_name'),
    nativeLanguage: text('native_language'),
    targetLanguageCode: text('target_language_code'),
    cefrLevel: text('cefr_level'),
    targetLanguagesJson: text('target_languages_json'),
    bio: text('bio'),
    country: text('country'),
    timezone: text('timezone'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    index('idx_users_email').on(table.email),
    index('idx_users_target_lang').on(table.targetLanguageCode),
  ]
);

/**
 * 2. Language Preferences & Proficiency
 */
export const userLanguagePreferences = pgTable(
  'user_language_preferences',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    languageCode: text('language_code').notNull(),
    languageName: text('language_name').notNull(),
    proficiencyLevel: text('proficiency_level').notNull().default('B1'),
    goal: text('goal'),
    isNative: boolean('is_native').notNull().default(false),
    isPrimaryTarget: boolean('is_primary_target').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_user_lang_pref').on(table.userUid, table.languageCode, table.isNative),
    index('idx_user_lang_pref_uid').on(table.userUid),
  ]
);

/**
 * 3. User Verification & Learner Accounts (migrated from .data/verified-accounts.json)
 * Passwords are stored strictly as scrypt salted hashes, never plaintext.
 */
export const learnerAccounts = pgTable(
  'learner_accounts',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id').notNull().unique(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    nativeLanguage: text('native_language').default('English'),
    bio: text('bio'),
    country: text('country'),
    timezone: text('timezone'),
    avatarStorageKey: text('avatar_storage_key'),
    avatarUrl: text('avatar_url'),
    passwordSalt: text('password_salt').notNull(),
    passwordHash: text('password_hash').notNull(),
    verifiedId: text('verified_id').notNull().unique(),
    isVerified: boolean('is_verified').notNull().default(false),
    role: text('role').notNull().default('learner'),
    targetLanguageCode: text('target_language_code').notNull().default('de'),
    level: text('level').notNull().default('B1'),
    targetLanguages: jsonb('target_languages').$type<Array<{ language: string; level: string; goal: string }>>(),
    learningStats: jsonb('learning_stats').$type<Record<string, unknown>>(),
    lastVerifiedAt: timestamp('last_verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_learner_accounts_email').on(table.email),
    index('idx_learner_accounts_verified').on(table.isVerified),
  ]
);

export const userVerifications = pgTable(
  'user_verifications',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id').notNull(),
    email: text('email').notNull(),
    verifiedBadgeId: text('verified_badge_id').notNull().unique(),
    verificationMethod: text('verification_method').notNull().default('email_otp'),
    status: text('status').notNull().default('verified'),
    verifiedAt: timestamp('verified_at').defaultNow().notNull(),
    expiresAt: timestamp('expires_at'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_user_verifications_user').on(table.userId),
    index('idx_user_verifications_email').on(table.email),
  ]
);

/**
 * 4. Friendships & Connection Requests
 */
export const friendships = pgTable(
  'friendships',
  {
    id: serial('id').primaryKey(),
    requesterId: text('requester_id').notNull(),
    addresseeId: text('addressee_id').notNull(),
    status: text('status').notNull().default('pending'), // pending | accepted | declined | blocked
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_friendships_pair').on(table.requesterId, table.addresseeId),
    index('idx_friendships_addressee_status').on(table.addresseeId, table.status),
  ]
);

/**
 * 5. Chat Conversations & Participants
 */
export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    type: text('type').notNull().default('direct'), // direct | room | teacher
    roomId: text('room_id'),
    title: text('title'),
    createdByUserId: text('created_by_user_id'),
    lastMessageAt: timestamp('last_message_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_conversations_type_last_msg').on(table.type, table.lastMessageAt),
    index('idx_conversations_room_id').on(table.roomId),
  ]
);

export const conversationParticipants = pgTable(
  'conversation_participants',
  {
    id: serial('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    role: text('role').notNull().default('member'), // member | teacher | host | moderator
    lastReadAt: timestamp('last_read_at'),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_conv_participant').on(table.conversationId, table.userId),
    index('idx_conv_participant_user').on(table.userId),
  ]
);

/**
 * 6. Chat Messages (idempotent via clientMessageId for dedup across retries)
 */
export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id'),
    roomId: text('room_id'),
    senderId: text('sender_id').notNull(),
    senderName: text('sender_name').notNull(),
    senderAvatarUrl: text('sender_avatar_url'),
    content: text('content').notNull(),
    messageType: text('message_type').notNull().default('text'), // text | system | correction | file
    clientMessageId: text('client_message_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_messages_room_created').on(table.roomId, table.createdAt),
    index('idx_messages_conv_created').on(table.conversationId, table.createdAt),
    index('idx_messages_sender').on(table.senderId),
    uniqueIndex('uq_messages_client_id')
      .on(table.senderId, table.clientMessageId)
      .where(sql`${table.clientMessageId} IS NOT NULL`),
  ]
);

/**
 * 7. Language Rooms & Communities
 */
export const rooms = pgTable(
  'rooms',
  {
    id: text('id').primaryKey(),
    joinCode: text('join_code'),
    title: text('title').notNull(),
    topic: text('topic'),
    language: text('language').notNull().default('English'),
    level: text('level').notNull().default('All Levels'),
    roomType: text('room_type').notNull().default('community'), // community | private | teacher | random
    hostUserId: text('host_user_id'),
    hostName: text('host_name'),
    isPrivate: boolean('is_private').notNull().default(false),
    isHiddenFromDirectory: boolean('is_hidden_from_directory').notNull().default(false),
    maxParticipants: integer('max_participants').notNull().default(12),
    teacherId: text('teacher_id'),
    payload: jsonb('payload').$type<Record<string, unknown>>(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_rooms_language_active').on(table.language, table.isActive),
    index('idx_rooms_join_code').on(table.joinCode),
    index('idx_rooms_teacher_id').on(table.teacherId),
  ]
);

/**
 * 8. Room Memberships
 */
export const roomMemberships = pgTable(
  'room_memberships',
  {
    id: serial('id').primaryKey(),
    roomId: text('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    role: text('role').notNull().default('participant'), // host | moderator | speaker | participant
    status: text('status').notNull().default('active'), // active | left | banned
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
    leftAt: timestamp('left_at'),
  },
  (table) => [
    uniqueIndex('uq_room_membership').on(table.roomId, table.userId),
    index('idx_room_membership_user').on(table.userId),
  ]
);

/**
 * 9. Online Presence (distributed mirror alongside Redis ephemeral state)
 */
export const userPresence = pgTable(
  'user_presence',
  {
    userId: text('user_id').primaryKey(),
    displayName: text('display_name').notNull(),
    status: text('status').notNull().default('online'), // online | in_room | away | offline
    device: text('device').notNull().default('desktop'),
    currentRoomId: text('current_room_id'),
    learningLanguage: text('learning_language'),
    nativeLanguage: text('native_language'),
    country: text('country'),
    isVerified: boolean('is_verified').notNull().default(false),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_user_presence_status_seen').on(table.status, table.lastSeenAt),
    index('idx_user_presence_room').on(table.currentRoomId),
  ]
);

/**
 * 10. Voice & Video Call Metadata (zero audio/video payloads stored)
 */
export const callSessions = pgTable(
  'call_sessions',
  {
    id: text('id').primaryKey(),
    roomId: text('room_id').notNull(),
    initiatorUserId: text('initiator_user_id').notNull(),
    callType: text('call_type').notNull().default('video'), // voice | video | random | teacher
    status: text('status').notNull().default('active'), // ringing | active | ended | missed | failed
    participantCountPeak: integer('participant_count_peak').notNull().default(1),
    startedAt: timestamp('started_at').defaultNow().notNull(),
    endedAt: timestamp('ended_at'),
    durationSeconds: integer('duration_seconds'),
    qualityMetrics: jsonb('quality_metrics').$type<Record<string, unknown>>(),
  },
  (table) => [
    index('idx_call_sessions_room_started').on(table.roomId, table.startedAt),
    index('idx_call_sessions_initiator').on(table.initiatorUserId),
  ]
);

/**
 * 11. Learning Activities & Progress
 */
export const learningActivities = pgTable(
  'learning_activities',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id').notNull(),
    activityType: text('activity_type').notNull(), // drill | ai_chat | grammar_check | pronunciation | room_session | teacher_lesson
    targetLanguage: text('target_language').notNull(),
    cefrLevel: text('cefr_level'),
    score: integer('score'),
    durationSeconds: integer('duration_seconds'),
    xpEarned: integer('xp_earned').notNull().default(0),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_learning_activities_user_created').on(table.userId, table.createdAt),
    index('idx_learning_activities_type_lang').on(table.activityType, table.targetLanguage),
  ]
);

/**
 * 12. Study Tasks (backward-compatible with existing columns & API)
 */
export const studyTasks = pgTable(
  'study_tasks',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    googleTaskId: text('google_task_id'),
    googleTaskListId: text('google_task_list_id'),
    title: text('title').notNull(),
    notes: text('notes'),
    targetLanguage: text('target_language'),
    dueDate: text('due_date'),
    status: text('status').notNull().default('needsAction'),
    syncedToGoogle: boolean('synced_to_google').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    index('idx_study_tasks_user_created').on(table.userId, table.createdAt),
    index('idx_study_tasks_status').on(table.status),
    uniqueIndex('uq_study_tasks_google_task_id')
      .on(table.userId, table.googleTaskId)
      .where(sql`${table.googleTaskId} IS NOT NULL`),
  ]
);

/**
 * 13. AI Learning History & Usage Metering
 */
export const aiLearningHistory = pgTable(
  'ai_learning_history',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id'),
    feature: text('feature').notNull(), // analyze | chat | stream | drills | pronunciation
    modelUsed: text('model_used'),
    targetLanguage: text('target_language'),
    cefrLevel: text('cefr_level'),
    latencyMs: integer('latency_ms'),
    cacheHit: boolean('cache_hit').notNull().default(false),
    promptChars: integer('prompt_chars').notNull().default(0),
    responseChars: integer('response_chars').notNull().default(0),
    status: text('status').notNull().default('ok'), // ok | fallback | rate_limited | error
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_ai_history_user_created').on(table.userId, table.createdAt),
    index('idx_ai_history_feature_created').on(table.feature, table.createdAt),
  ]
);

/**
 * 14. Drill History (replaces .data/drill-history.json)
 */
export const drillHistoryEntries = pgTable(
  'drill_history_entries',
  {
    id: serial('id').primaryKey(),
    language: text('language').notNull(),
    normalizedKey: text('normalized_key').notNull(),
    promptText: text('prompt_text').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_drill_history_lang_key').on(table.language, table.normalizedKey),
    index('idx_drill_history_lang_created').on(table.language, table.createdAt),
  ]
);

/**
 * 15. Subscription Plans, Active Subscriptions & Payment Transactions
 * Strictly zero card numbers, CVVs, or raw payment credentials stored.
 */
export const subscriptionPlans = pgTable(
  'subscription_plans',
  {
    id: text('id').primaryKey(), // e.g., teacher_pass_default, teacher_pass_t_hannah_lindner
    name: text('name').notNull(),
    planType: text('plan_type').notNull().default('teacher_monthly'), // teacher_monthly | platform_pro
    teacherId: text('teacher_id'),
    amountMinor: integer('amount_minor').notNull(), // paise/cents (e.g. 99900 = ₹999, 100 = ₹1)
    currency: text('currency').notNull().default('INR'),
    billingPeriodDays: integer('billing_period_days').notNull().default(30),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_sub_plans_active_type').on(table.isActive, table.planType),
    index('idx_sub_plans_teacher').on(table.teacherId),
  ]
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    userEmail: text('user_email'),
    planId: text('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id),
    teacherId: text('teacher_id'),
    status: text('status').notNull().default('active'), // pending | active | expired | cancelled | refunded
    provider: text('provider').notNull().default('internal'),
    providerSubscriptionId: text('provider_subscription_id'),
    currentPeriodStart: timestamp('current_period_start').notNull().defaultNow(),
    currentPeriodEnd: timestamp('current_period_end').notNull(),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_subscriptions_user_status').on(table.userId, table.status),
    index('idx_subscriptions_teacher_end').on(table.teacherId, table.currentPeriodEnd),
  ]
);

export const paymentTransactions = pgTable(
  'payment_transactions',
  {
    id: text('id').primaryKey(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    userId: text('user_id').notNull(),
    userEmail: text('user_email'),
    subscriptionId: text('subscription_id'),
    teacherId: text('teacher_id'),
    provider: text('provider').notNull().default('internal'), // razorpay | stripe | upi | internal
    providerOrderId: text('provider_order_id'),
    providerPaymentId: text('provider_payment_id'),
    paymentMethodLabel: text('payment_method_label'), // e.g., "UPI", "Card" (no raw details!)
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull().default('INR'),
    status: text('status').notNull().default('succeeded'), // pending | succeeded | failed | refunded
    referenceCode: text('reference_code'),
    verifiedByWebhook: boolean('verified_by_webhook').notNull().default(false),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_payment_tx_user_created').on(table.userId, table.createdAt),
    index('idx_payment_tx_provider_payment').on(table.provider, table.providerPaymentId),
    index('idx_payment_tx_status').on(table.status),
  ]
);

/**
 * 16. Teacher Access Passes, Applications & Bookings
 * (migrated from .data/teacher-access-passes.json & .data/teacher-applications.json)
 */
export const teacherAccessPasses = pgTable(
  'teacher_access_passes',
  {
    id: text('id').primaryKey(),
    ownerKey: text('owner_key').notNull(),
    userId: text('user_id').notNull(),
    userEmail: text('user_email').notNull(),
    teacherId: text('teacher_id').notNull(),
    teacherName: text('teacher_name'),
    amountInr: integer('amount_inr').notNull(),
    currency: text('currency').notNull().default('INR'),
    paymentMethod: text('payment_method').notNull(),
    paymentRef: text('payment_ref').notNull(),
    purchasedAt: timestamp('purchased_at').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_teacher_passes_owner').on(table.ownerKey),
    index('idx_teacher_passes_user_teacher').on(table.userId, table.teacherId),
    index('idx_teacher_passes_email_teacher').on(table.userEmail, table.teacherId),
    index('idx_teacher_passes_expires').on(table.expiresAt),
  ]
);

export const teacherApplications = pgTable(
  'teacher_applications',
  {
    id: text('id').primaryKey(),
    applicantName: text('applicant_name').notNull(),
    applicantEmail: text('applicant_email').notNull(),
    status: text('status').notNull().default('pending_review'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    submittedAt: timestamp('submitted_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_teacher_apps_email').on(table.applicantEmail),
    index('idx_teacher_apps_status_submitted').on(table.status, table.submittedAt),
  ]
);

export const teacherBookings = pgTable(
  'teacher_bookings',
  {
    id: text('id').primaryKey(),
    teacherId: text('teacher_id').notNull(),
    studentId: text('student_id').notNull(),
    studentEmail: text('student_email'),
    status: text('status').notNull().default('confirmed'), // confirmed | completed | cancelled
    scheduledFor: timestamp('scheduled_for'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_teacher_bookings_teacher').on(table.teacherId),
    index('idx_teacher_bookings_student').on(table.studentId),
    index('idx_teacher_bookings_status').on(table.status),
  ]
);

/**
 * 17. Notifications & Moderation Reports
 */
export const notifications = pgTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    type: text('type').notNull(), // message | booking | payment | system | moderation
    title: text('title').notNull(),
    body: text('body').notNull(),
    actionUrl: text('action_url'),
    isRead: boolean('is_read').notNull().default(false),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_notifications_user_read_created').on(table.userId, table.isRead, table.createdAt),
  ]
);

export const moderationReports = pgTable(
  'moderation_reports',
  {
    id: text('id').primaryKey(),
    reporterUserId: text('reporter_user_id').notNull(),
    targetType: text('target_type').notNull(), // user | message | room | teacher
    targetId: text('target_id').notNull(),
    reason: text('reason').notNull(),
    details: text('details'),
    status: text('status').notNull().default('open'), // open | reviewing | resolved | dismissed
    reviewedBy: text('reviewed_by'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_moderation_reports_status_created').on(table.status, table.createdAt),
    index('idx_moderation_reports_target').on(table.targetType, table.targetId),
  ]
);

/**
 * 18. Shared Auth Sessions (SHA-256 token hash only — never raw session token)
 */
export const authSessions = pgTable(
  'auth_sessions',
  {
    id: serial('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    userId: text('user_id').notNull(),
    email: text('email').notNull(),
    role: text('role').notNull().default('learner'),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_auth_sessions_user').on(table.userId),
    index('idx_auth_sessions_expires').on(table.expiresAt),
  ]
);

/**
 * 19. Shared Expiring OTP Challenges (HMAC/SHA-256 hash — never plaintext OTP)
 */
export const otpChallenges = pgTable(
  'otp_challenges',
  {
    challengeId: text('challenge_id').primaryKey(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    nativeLanguage: text('native_language'),
    bio: text('bio'),
    otpHash: text('otp_hash').notNull(),
    purpose: text('purpose').notNull().default('signin'), // signin | create-profile | profile-update
    profileUserId: text('profile_user_id'),
    targetLanguageCode: text('target_language_code').notNull().default('de'),
    level: text('level').notNull().default('B1'),
    accountExisted: boolean('account_existed').notNull().default(false),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    consumedAt: timestamp('consumed_at'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_otp_challenges_email_purpose').on(table.email, table.purpose),
    index('idx_otp_challenges_expires').on(table.expiresAt),
  ]
);

/**
 * 20. Stored Files Metadata (Google Cloud Storage object registry)
 */
export const storedFiles = pgTable(
  'stored_files',
  {
    id: text('id').primaryKey(),
    ownerUserId: text('owner_user_id').notNull(),
    bucket: text('bucket').notNull(),
    objectKey: text('object_key').notNull().unique(),
    folder: text('folder').notNull().default('avatars'), // avatars | attachments | teacher-docs
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    visibility: text('visibility').notNull().default('private'), // private | public
    status: text('status').notNull().default('active'), // active | deleted
    createdAt: timestamp('created_at').defaultNow().notNull(),
    deletedAt: timestamp('deleted_at'),
  },
  (table) => [
    index('idx_stored_files_owner_status').on(table.ownerUserId, table.status),
    index('idx_stored_files_created').on(table.createdAt),
  ]
);

/**
 * 21. Background Job Execution Ledger (paired with BullMQ over Redis)
 */
export const backgroundJobs = pgTable(
  'background_jobs',
  {
    id: text('id').primaryKey(),
    queueName: text('queue_name').notNull(),
    jobName: text('job_name').notNull(),
    status: text('status').notNull().default('queued'), // queued | active | completed | failed
    attempts: integer('attempts').notNull().default(0),
    payloadSummary: jsonb('payload_summary').$type<Record<string, unknown>>(),
    lastError: text('last_error'),
    scheduledAt: timestamp('scheduled_at').defaultNow().notNull(),
    completedAt: timestamp('completed_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_bg_jobs_queue_status').on(table.queueName, table.status),
    index('idx_bg_jobs_scheduled').on(table.scheduledAt),
  ]
);

/**
 * 22. AI Usage & Daily Cost Control Rollup
 */
export const aiUsageDaily = pgTable(
  'ai_usage_daily',
  {
    id: serial('id').primaryKey(),
    usageDate: text('usage_date').notNull(), // YYYY-MM-DD (UTC)
    scopeKey: text('scope_key').notNull(), // "global" or "user:<userId>"
    requestCount: integer('request_count').notNull().default(0),
    promptChars: integer('prompt_chars').notNull().default(0),
    responseChars: integer('response_chars').notNull().default(0),
    estimatedCostMicroUsd: integer('estimated_cost_micro_usd').notNull().default(0),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_ai_usage_daily_scope').on(table.usageDate, table.scopeKey),
    index('idx_ai_usage_daily_date').on(table.usageDate),
  ]
);

/**
 * Drizzle Relations
 */
export const usersRelations = relations(users, ({ many }) => ({
  studyTasks: many(studyTasks),
  languagePreferences: many(userLanguagePreferences),
}));

export const userLanguagePreferencesRelations = relations(userLanguagePreferences, ({ one }) => ({
  user: one(users, {
    fields: [userLanguagePreferences.userUid],
    references: [users.uid],
  }),
}));

export const studyTasksRelations = relations(studyTasks, ({ one }) => ({
  author: one(users, {
    fields: [studyTasks.userId],
    references: [users.id],
  }),
}));

export const conversationsRelations = relations(conversations, ({ many }) => ({
  participants: many(conversationParticipants),
  messages: many(messages),
}));

export const conversationParticipantsRelations = relations(conversationParticipants, ({ one }) => ({
  conversation: one(conversations, {
    fields: [conversationParticipants.conversationId],
    references: [conversations.id],
  }),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
}));

export const roomsRelations = relations(rooms, ({ many }) => ({
  memberships: many(roomMemberships),
}));

export const roomMembershipsRelations = relations(roomMemberships, ({ one }) => ({
  room: one(rooms, {
    fields: [roomMemberships.roomId],
    references: [rooms.id],
  }),
}));

export const subscriptionPlansRelations = relations(subscriptionPlans, ({ many }) => ({
  subscriptions: many(subscriptions),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  plan: one(subscriptionPlans, {
    fields: [subscriptions.planId],
    references: [subscriptionPlans.id],
  }),
}));
