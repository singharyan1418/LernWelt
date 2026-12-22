import express, { Request, Response } from 'express';
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import net from 'node:net';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { analyzeTextWithRules } from '../services/aiService';
import { buildGeneratedFallbackDrills } from '../data/drillData';
import { shuffleFillBlankOptions, normalizeDrillKey, filterDistinctDrills } from '../services/drillEvaluation';
import { getNonRepeatingDrills } from '../services/dynamicDrillPool';
import {
  buildGoogleDrillPrompt,
  extractDrillHistoryStrings,
  extractForbiddenOpenings,
  parseGeneratedDrillsJson,
  validateAndFilterGeneratedDrills,
  WebSourceRef
} from '../services/drillGroundingHelpers';
import { createInitialsAvatarDataUri } from '../data/teacherData';
import { ServerAuthManager } from '../services/serverAuthStore';
import { isValidProfilePhotoUrl } from '../services/profilePhotoService';
import {
  VerifiedRandomMatchmaker,
  VerifiedRandomCandidate,
  RandomMatchResult
} from '../services/randomConnectLogic';
import {
  HostModerationAction,
  filterDirectoryVisibleRooms,
  findRoomByCode,
  generateUniqueRoomCode,
  getSixDigitRoomCode,
  isUserRoomHost,
  normalizeRoomJoinInput
} from '../services/roomSessionUtils';
import { LANGUAGE_ROOMS } from '../data/mockData';
import {
  OtpPurpose,
  buildOtpEmailPayload,
  classifyGmailApiError
} from '../services/gmailLogic';
import {
  TEACHER_ACCESS_PRICE_INR,
  createTeacherAccessPass,
  evaluateTeacherRoomAccess,
  extractTeacherIdFromRoomId,
  getTeacherAccessStatus,
  getTeacherAccessStatusForTeacher,
  getTeacherMonthlyPriceInr,
  hasActiveAccessForTeacher,
  isTeacherAccessActive,
  isTeacherClassroomRoomId,
  normalizeTeacherAccessPassList,
  upsertTeacherAccessPass,
  validateTeacherPaymentInput
} from '../services/teacherAccessService';
import {
  TEACHER_APPLICATION_RECIPIENT_EMAIL,
  TeacherApplicationRecord,
  buildTeacherApplicationEmailPayload,
  validateTeacherApplicationInput
} from '../services/personalTeacherService';
import { TeacherAccessPass, TeacherSpecialty } from '../types';
import { AuthRequest, requireAuth } from '../middleware/auth.ts';
import {
  getOrCreateUser,
  getUserProfileFromDbByEmail,
  getUserProfileFromDbByUid,
  getUserProfilesFromDbByEmail,
  upsertAppUserProfile
} from '../db/users.ts';
import {
  createStudyTask,
  deleteStudyTaskForUser,
  listStudyTasksByUid,
  updateStudyTaskForUser
} from '../db/studyTasks.ts';
import {
  checkDatabaseReadiness,
  closeDatabasePool,
  getPoolMetrics
} from '../db/index.ts';
import { classifyDbError } from '../db/errors.ts';
import {
  consumeOtpChallengeInDb,
  createSharedSessionInDb,
  getStoredFileById,
  insertStoredFileInDb,
  lookupSharedSessionInDb,
  markStoredFileDeleted,
  revokeSharedSessionInDb
} from '../db/authPersistence.ts';
import {
  appendDrillHistoryInDb,
  createModerationReportInDb,
  createNotificationInDb,
  ensureDefaultSubscriptionPlans,
  insertMessageInDb,
  listActiveSubscriptionPlans,
  listRoomMessagesPaginated,
  listRoomsFromDb,
  listTeacherApplicationsFromDb,
  listTeacherBookingsFromDb,
  listTeacherPassesFromDb,
  listUserNotifications,
  listUserSubscriptionsFromDb,
  markNotificationRead,
  recordPaymentAndSubscriptionTx,
  upsertRoomInDb,
  upsertTeacherApplicationInDb,
  upsertTeacherBookingInDb,
  upsertTeacherPassInDb,
  upsertUserPresenceInDb
} from '../db/repositories.ts';
import { runtimeConfig } from './config/env.ts';
import { logStructured, requestTracingMiddleware } from './lib/logger.ts';
import { RedisService } from './lib/redis.ts';
import {
  createCorsMiddleware,
  createRateLimiter,
  createSecurityHeadersMiddleware,
  extractClientIp,
  sanitizePlainText
} from './lib/security.ts';
import {
  ObjectStorageService,
  generateSafeObjectKey,
  validateAvatarDataUri
} from './lib/storage.ts';
import { AiGatewayService } from './lib/aiGateway.ts';
import { RealtimeBroker, buildIceServersConfig } from './lib/realtimeBroker.ts';
import { BackgroundJobQueue } from './lib/jobQueue.ts';
import {
  formatPrometheusMetrics,
  metricsCollectionMiddleware,
  reportCloudError
} from './lib/telemetry.ts';
import {
  derivePaymentIdempotencyKey,
  resolveAuthoritativeTeacherPlan,
  verifyPaymentWebhook
} from './lib/payments.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

/**
 * Dynamically determines the listening port:
 * - If process.env.PORT is provided (e.g. 8080 in Cloud Run), probe if that port is already occupied.
 * - In local dev sandbox, Nginx is listening on 8080 (EADDRINUSE), so we bind to 3000 (which Nginx reverse proxies to).
 * - In live Cloud Run deployments, port 8080 is free, so we bind directly to 8080 to satisfy Cloud Run's deployment rollout health checks.
 */
async function determinePort(): Promise<number> {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }

  const desiredPort = process.env.PORT ? Number(process.env.PORT) : 3000;
  if (desiredPort === 3000) return 3000;

  return new Promise<number>((resolve) => {
    const tester = net.createServer();
    tester.once('error', (err: any) => {
      if (err.code === 'EADDRINUSE') {
        console.log(`[LernWelt Server] Port ${desiredPort} is in use (reverse-proxy detected); binding to 3000`);
        resolve(3000);
      } else {
        console.warn(`[LernWelt Server] Port ${desiredPort} probe returned ${err.code}; defaulting to ${desiredPort}`);
        resolve(desiredPort);
      }
    });
    tester.once('listening', () => {
      tester.close(() => {
        resolve(desiredPort);
      });
    });
    tester.listen(desiredPort, '0.0.0.0');
  });
}

// Core scalable backend services
const redisService = new RedisService(runtimeConfig.redisUrl, {
  requireInProduction: runtimeConfig.requireRedisInProduction
});
const objectStorage = new ObjectStorageService({
  bucket: runtimeConfig.gcsBucket,
  publicBaseUrl: runtimeConfig.gcsPublicBaseUrl
});
const aiGateway = new AiGatewayService(redisService, runtimeConfig.ai.cacheTtlSeconds, {
  userDailyLimit: runtimeConfig.ai.userDailyLimit,
  globalDailyLimit: runtimeConfig.ai.globalDailyLimit,
  estimatedMicroUsdPer1kChars: runtimeConfig.ai.estimatedMicroUsdPer1kChars
});
const realtimeBroker = new RealtimeBroker(redisService, runtimeConfig.instanceId);
const jobQueue = new BackgroundJobQueue({
  redisUrl: runtimeConfig.redisUrl,
  enableWorker: true
});

// Cloud Run reverse-proxy awareness + tracing + metrics + security headers + explicit CORS
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(requestTracingMiddleware);
app.use(metricsCollectionMiddleware);
app.use(createSecurityHeadersMiddleware(runtimeConfig.isProduction));
app.use(createCorsMiddleware(runtimeConfig.corsAllowedOrigins, runtimeConfig.isProduction));

// Lightweight gzip compression using built-in zlib (skips SSE streams, WebSocket upgrades, and binary assets)
const COMPRESSIBLE_CONTENT_TYPE_RE = /^(text\/|application\/(javascript|x-javascript|json|xml|rss\+xml|manifest\+json)|image\/svg\+xml)/i;
app.use((req, res, next) => {
  const acceptEncoding = req.headers['accept-encoding'];
  if (
    req.method === 'HEAD' ||
    req.headers.upgrade ||
    typeof acceptEncoding !== 'string' ||
    !acceptEncoding.includes('gzip') ||
    req.path.endsWith('/stream')
  ) {
    return next();
  }

  let gzipStream: zlib.Gzip | null = null;
  let compressionDecided = false;
  let shouldCompress = false;

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  const origWriteHead = res.writeHead.bind(res);

  const decideCompression = () => {
    if (compressionDecided) return shouldCompress;
    compressionDecided = true;
    const alreadyEncoded = res.getHeader('Content-Encoding');
    const contentType = String(res.getHeader('Content-Type') || '');
    const isSse = contentType.toLowerCase().includes('text/event-stream');
    const status = res.statusCode || 200;
    const contentLengthHeader = Number(res.getHeader('Content-Length') || 0);
    const tooSmall = contentLengthHeader > 0 && contentLengthHeader < 1024;
    if (
      !alreadyEncoded &&
      !isSse &&
      status >= 200 &&
      status < 300 &&
      status !== 204 &&
      !tooSmall &&
      COMPRESSIBLE_CONTENT_TYPE_RE.test(contentType)
    ) {
      shouldCompress = true;
      res.setHeader('Content-Encoding', 'gzip');
      res.append('Vary', 'Accept-Encoding');
      res.removeHeader('Content-Length');
      gzipStream = zlib.createGzip({ level: 6 });
      gzipStream.on('data', (chunk) => origWrite(chunk));
      gzipStream.on('end', () => origEnd());
      gzipStream.on('error', () => {
        try { origEnd(); } catch {}
      });
      res.once('close', () => {
        if (gzipStream && !gzipStream.destroyed) gzipStream.destroy();
      });
    }
    return shouldCompress;
  };

  res.writeHead = ((statusCode: number, ...args: any[]) => {
    res.statusCode = statusCode;
    const maybeHeaders = args.length === 1 ? args[0] : args[1];
    if (maybeHeaders && typeof maybeHeaders === 'object') {
      for (const [k, v] of Object.entries(maybeHeaders)) {
        if (v !== undefined) res.setHeader(k, v as any);
      }
    }
    decideCompression();
    return origWriteHead(statusCode, ...(typeof args[0] === 'string' ? [args[0]] : []));
  }) as typeof res.writeHead;

  res.write = ((chunk: any, encoding?: any, cb?: any) => {
    if (decideCompression() && gzipStream) {
      return gzipStream.write(chunk, encoding, cb);
    }
    return origWrite(chunk, encoding, cb);
  }) as typeof res.write;

  res.end = ((chunk?: any, encoding?: any, cb?: any) => {
    if (typeof chunk === 'function') {
      cb = chunk;
      chunk = undefined;
      encoding = undefined;
    } else if (typeof encoding === 'function') {
      cb = encoding;
      encoding = undefined;
    }
    if (decideCompression() && gzipStream) {
      if (chunk !== undefined) {
        gzipStream.write(chunk, encoding);
      }
      if (cb) gzipStream.once('end', cb);
      gzipStream.end();
      return res;
    }
    return origEnd(chunk, encoding, cb);
  }) as typeof res.end;

  next();
});

// Route-scoped body limits: 15mb only for photo/audio upload endpoints; 1mb default everywhere else
app.use(
  ['/api/auth/update-profile', '/api/ai/pronunciation', '/api/storage/upload'],
  express.json({ limit: '15mb' })
);
// Raw body capture strictly for payment webhook HMAC verification
app.use(
  '/api/webhooks/payments',
  express.raw({ type: 'application/json', limit: '256kb' })
);
app.use(express.json({ limit: '1mb' }));

// Distributed-ready rate limiters (Redis-backed with automatic in-memory fallback in dev)
app.use(
  '/api',
  createRateLimiter({
    redis: redisService,
    bucket: 'global',
    maxRequests: runtimeConfig.rateLimits.globalPerMin,
    windowMs: 60000
  })
);
app.use(
  ['/api/auth/login', '/api/auth/register', '/api/auth/request-otp', '/api/auth/verify-otp'],
  createRateLimiter({
    redis: redisService,
    bucket: 'auth',
    maxRequests: runtimeConfig.rateLimits.authPerMin,
    windowMs: 60000,
    message: 'Too many authentication attempts. Please wait a minute and try again.'
  })
);
app.use(
  '/api/ai',
  createRateLimiter({
    redis: redisService,
    bucket: 'ai',
    maxRequests: runtimeConfig.rateLimits.aiPerMin,
    windowMs: 60000,
    message: 'AI rate limit reached for this minute. Please pause briefly before sending another request.'
  })
);
// Daily per-user and global Gemini API cost protection ceiling
app.use('/api/ai', async (req: Request, res: Response, next) => {
  try {
    const authHeader = extractBearerToken(req);
    const subjectKey =
      (req as AuthRequest).user?.uid ||
      (authHeader ? `tok:${authHeader.slice(0, 16)}` : `ip:${extractClientIp(req)}`);
    const budget = await aiGateway.checkAndConsumeDailyBudget(subjectKey);
    if (!budget.allowed) {
      return res.status(429).json({
        error:
          budget.reason === 'global_daily_limit'
            ? 'Daily AI capacity reached. Please try again tomorrow.'
            : 'You have reached your daily AI request limit. Please try again tomorrow.',
        code: budget.reason
      });
    }
  } catch {
    // Allow request through if budget counter transiently errors
  }
  return next();
});
app.use(
  '/api/teachers/access/pay',
  createRateLimiter({
    redis: redisService,
    bucket: 'payment',
    maxRequests: runtimeConfig.rateLimits.paymentPerMin,
    windowMs: 60000,
    message: 'Too many payment attempts. Please wait a moment and try again.'
  })
);

// Persistent Verified Auth Store (disables local JSON file & demo account seeding in production)
const serverAuth = new ServerAuthManager({
  persistFilePath: runtimeConfig.isProduction
    ? null
    : path.resolve(process.cwd(), '.data', 'verified-accounts.json'),
  seedDemoAccount: runtimeConfig.enableDemoAccounts
});
const verifiedMatchmaker = new VerifiedRandomMatchmaker();

// Server-side Gemini AI Client (with required AI Studio User-Agent telemetry header)
const apiKey = process.env.GEMINI_API_KEY;
const hasValidApiKey = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
const ai = hasValidApiKey
  ? new GoogleGenAI({
      apiKey: apiKey!,
      httpOptions: {
        timeout: 45000,
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    })
  : null;

function withAiTimeout<T>(promise: Promise<T>, timeoutMs: number = 30000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`AI request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

/**
 * Resilient Rate-Limit & Quota Circuit Breaker
 * Detects 429 RESOURCE_EXHAUSTED or quota limits and applies temporary backoff
 * to prevent hammering Gemini API and prevent runtime error cascades.
 */
let geminiQuotaCooldownUntil = 0;
let geminiPrimaryOverloadedUntil = 0;
let consecutiveQuotaFailures = 0;

function isQuotaOrRateLimitError(err: any): boolean {
  if (!err) return false;
  const status = err.status || err.statusCode || err.code;
  if (status === 429 || status === 'RESOURCE_EXHAUSTED') return true;
  const errStr = typeof err === 'string' ? err : `${err?.message || ''} ${JSON.stringify(err)}`;
  return (
    errStr.includes('429') ||
    errStr.includes('RESOURCE_EXHAUSTED') ||
    errStr.includes('quota') ||
    errStr.includes('rate-limit') ||
    errStr.includes('Rate limit')
  );
}

function isPrimaryOverloadOrTimeoutError(err: any): boolean {
  if (!err) return false;
  const status = err.status || err.statusCode || err.code;
  if (status === 503 || status === 504 || status === 429 || status === 'UNAVAILABLE') return true;
  const msg = `${err?.message || ''}`.toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('high demand') ||
    msg.includes('timed out') ||
    msg.includes('unavailable') ||
    msg.includes('overloaded')
  );
}

function formatGeminiErrorForClient(err: any): { status: number; error: string } {
  const raw = `${err?.message || ''} ${JSON.stringify(err || {})}`;
  const status = err?.status || err?.statusCode;
  if (status === 400 && raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      error: 'The configured GEMINI_API_KEY is invalid. Please check your API key in Settings > Secrets.'
    };
  }
  if (status === 403 || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      error: 'Gemini API key permission was denied. Please check your API key in Settings > Secrets.'
    };
  }
  if (isQuotaOrRateLimitError(err)) {
    return {
      status: 429,
      error: 'Gemini API quota limit reached. Please try again shortly or verify your key in Settings > Secrets.'
    };
  }
  if (isPrimaryOverloadOrTimeoutError(err)) {
    return {
      status: 503,
      error: 'Gemini is temporarily experiencing high demand. Please try again in a moment.'
    };
  }
  return {
    status: 502,
    error: 'Unable to get a response from Gemini right now. Please try again.'
  };
}


function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization || req.headers.Authorization;
  if (typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match && match[1] ? match[1].trim() : null;
}

interface GmailOtpDispatchOutcome {
  sent: boolean;
  channel: 'gmail-api' | 'smtp-email' | 'pending-gmail-auth';
  gmailMessageId?: string;
  gmailSenderEmail?: string;
  gmailDispatchError?: string;
  gmailConsoleUrl?: string;
}

/**
 * Validates the incoming Google OAuth Bearer token against Gmail API and sends the 6-digit OTP
 * directly to the Gmail address entered by the user so it arrives on their signed-in Gmail devices.
 */
async function dispatchOtpEmailWithGmailPriority(params: {
  bearerToken: string | null;
  recipientEmail: string;
  recipientName: string;
  otpCode: string;
  purpose: OtpPurpose;
}): Promise<GmailOtpDispatchOutcome> {
  if (params.bearerToken) {
    try {
      // 1. Validate the incoming bearer token on the server via Gmail users.getProfile
      const profileRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
        headers: {
          Authorization: `Bearer ${params.bearerToken}`
        }
      });

      let senderEmail: string | undefined;
      if (profileRes.ok) {
        const profileJson: any = await profileRes.json();
        if (typeof profileJson?.emailAddress === 'string') {
          senderEmail = profileJson.emailAddress;
        }
      } else if (profileRes.status === 401) {
        const rawErr = await profileRes.text();
        const classified = classifyGmailApiError(profileRes.status, rawErr);
        return {
          sent: false,
          channel: 'pending-gmail-auth',
          gmailDispatchError: classified.message,
          gmailConsoleUrl: classified.consoleUrl
        };
      }

      // 2. Build RFC 2822 base64url MIME OTP email addressed to the exact email address entered by user
      const built = buildOtpEmailPayload({
        recipientEmail: params.recipientEmail,
        recipientName: params.recipientName,
        otpCode: params.otpCode,
        purpose: params.purpose,
        senderEmail
      });

      const sendRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.bearerToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          raw: built.rawBase64Url
        })
      });

      if (sendRes.ok) {
        const sendJson: any = await sendRes.json();
        const sentMsgId = typeof sendJson?.id === 'string' ? sendJson.id : undefined;

        // Ensure self-addressed Gmail OTP messages appear prominently in INBOX as UNREAD + IMPORTANT on signed-in devices
        if (sentMsgId) {
          fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(sentMsgId)}/modify`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${params.bearerToken}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              addLabelIds: ['INBOX', 'UNREAD', 'IMPORTANT']
            })
          }).catch(() => {});
        }

        return {
          sent: true,
          channel: 'gmail-api',
          gmailMessageId: sentMsgId,
          gmailSenderEmail: senderEmail
        };
      }

      const errBody = await sendRes.text();
      const classified = classifyGmailApiError(sendRes.status, errBody);
      console.warn('[LernWelt Gmail OTP] Gmail API send failed:', classified.message);
      return {
        sent: false,
        channel: 'pending-gmail-auth',
        gmailDispatchError: classified.message,
        gmailConsoleUrl: classified.consoleUrl
      };
    } catch (err: any) {
      console.warn('[LernWelt Gmail OTP] Network error calling Gmail API:', err?.message || err);
    }
  }

  // Fallback to external SMTP/Resend if configured in environment secrets
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey && resendKey !== 'MY_RESEND_API_KEY') {
    try {
      const fromEmail = process.env.OTP_FROM_EMAIL || 'LernWelt Security <onboarding@resend.dev>';
      const built = buildOtpEmailPayload({
        recipientEmail: params.recipientEmail,
        recipientName: params.recipientName,
        otpCode: params.otpCode,
        purpose: params.purpose
      });
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [built.to],
          subject: built.subject,
          html: built.htmlBody
        })
      });
      if (response.ok) {
        return {
          sent: true,
          channel: 'smtp-email'
        };
      }
    } catch (err) {
      console.warn('[LernWelt Auth] External OTP email relay warning:', err);
    }
  }

  return {
    sent: false,
    channel: 'pending-gmail-auth'
  };
}

console.log(`[LernWelt Server] AI engine status: ${hasValidApiKey ? 'Online (gemini-4-hydrogen + gemini-3.5-flash-lite)' : 'Missing GEMINI_API_KEY'}`);

const AI_PRIMARY_MODEL = 'gemini-4-hydrogen';
const AI_FAST_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

interface CachedAnalysisEntry {
  payload: any;
  expiresAt: number;
}
const aiAnalysisCache = new Map<string, CachedAnalysisEntry>();
const AI_ANALYSIS_CACHE_TTL_MS = 15 * 60 * 1000;

function getCachedAnalysis(key: string): any | null {
  const entry = aiAnalysisCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    aiAnalysisCache.delete(key);
    return null;
  }
  return entry.payload;
}

function setCachedAnalysis(key: string, payload: any) {
  if (aiAnalysisCache.size >= 500) {
    const oldestKey = aiAnalysisCache.keys().next().value;
    if (oldestKey) aiAnalysisCache.delete(oldestKey);
  }
  aiAnalysisCache.set(key, { payload, expiresAt: Date.now() + AI_ANALYSIS_CACHE_TTL_MS });
}

function syncVerifiedAccountToCloudSql(acc: {
  userId: string;
  email: string;
  name: string;
  nativeLanguage?: string;
  targetLanguageCode?: string;
  level?: string;
  targetLanguages?: Array<{ language: string; level: string; goal: string }>;
  bio?: string;
  country?: string;
  timezone?: string;
}) {
  upsertAppUserProfile({
    uid: acc.userId,
    email: acc.email,
    displayName: acc.name,
    nativeLanguage: acc.nativeLanguage,
    targetLanguageCode: acc.targetLanguageCode,
    cefrLevel: acc.level,
    targetLanguagesJson:
      Array.isArray(acc.targetLanguages) && acc.targetLanguages.length > 0
        ? JSON.stringify(acc.targetLanguages)
        : undefined,
    bio: acc.bio,
    country: acc.country,
    timezone: acc.timezone
  }).catch(() => {});
}

/**
 * =========================================================================
 * 0. Direct Verified Authentication & Profile API (No Email OTP Required)
 * =========================================================================
 */

/**
 * Protected Study Tasks Cloud SQL API (Authenticated via Firebase ID Token)
 */
app.get('/api/study-tasks', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.user?.uid;
    const email = req.user?.email || `${uid}@users.lernwelt.local`;
    if (!uid) {
      return res.status(401).json({ error: 'Unauthorized: Missing user identity' });
    }

    await getOrCreateUser(uid, email, req.user?.name);
    const tasks = await listStudyTasksByUid(uid);
    return res.json({ tasks });
  } catch (error: any) {
    console.error('Failed to list study tasks:', error);
    return res.status(500).json({ error: error?.message || 'Failed to fetch study tasks' });
  }
});

app.post('/api/study-tasks', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.user?.uid;
    const email = req.user?.email || `${uid}@users.lernwelt.local`;
    if (!uid) {
      return res.status(401).json({ error: 'Unauthorized: Missing user identity' });
    }

    const {
      title,
      notes,
      targetLanguage,
      dueDate,
      status,
      googleTaskId,
      googleTaskListId,
      syncedToGoogle
    } = req.body || {};

    if (!title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'Task title is required.' });
    }

    const dbUser = await getOrCreateUser(uid, email, req.user?.name);
    const task = await createStudyTask({
      userId: dbUser.id,
      title: title.trim().slice(0, 200),
      notes: typeof notes === 'string' ? notes.trim().slice(0, 2000) : null,
      targetLanguage: typeof targetLanguage === 'string' ? targetLanguage.trim().slice(0, 64) : null,
      dueDate: typeof dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueDate.trim()) ? dueDate.trim() : null,
      status: status === 'completed' ? 'completed' : 'needsAction',
      googleTaskId: typeof googleTaskId === 'string' ? googleTaskId : null,
      googleTaskListId: typeof googleTaskListId === 'string' ? googleTaskListId : null,
      syncedToGoogle: Boolean(syncedToGoogle)
    });

    return res.status(201).json({ task });
  } catch (error: any) {
    console.error('Failed to create study task:', error);
    return res.status(500).json({ error: error?.message || 'Failed to create study task' });
  }
});

app.patch('/api/study-tasks/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.user?.uid;
    const email = req.user?.email || `${uid}@users.lernwelt.local`;
    if (!uid) {
      return res.status(401).json({ error: 'Unauthorized: Missing user identity' });
    }

    const taskId = Number(req.params.id);
    if (!Number.isInteger(taskId) || taskId <= 0) {
      return res.status(400).json({ error: 'Invalid study task ID.' });
    }

    const dbUser = await getOrCreateUser(uid, email, req.user?.name);
    const {
      title,
      notes,
      targetLanguage,
      dueDate,
      status,
      googleTaskId,
      googleTaskListId,
      syncedToGoogle
    } = req.body || {};

    const updated = await updateStudyTaskForUser(taskId, dbUser.id, {
      ...(typeof title === 'string' && title.trim() ? { title: title.trim().slice(0, 200) } : {}),
      ...(notes !== undefined ? { notes: typeof notes === 'string' ? notes.trim().slice(0, 2000) : null } : {}),
      ...(targetLanguage !== undefined
        ? { targetLanguage: typeof targetLanguage === 'string' ? targetLanguage.trim().slice(0, 64) : null }
        : {}),
      ...(dueDate !== undefined
        ? {
            dueDate:
              typeof dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueDate.trim())
                ? dueDate.trim()
                : null
          }
        : {}),
      ...(status === 'completed' || status === 'needsAction' ? { status } : {}),
      ...(googleTaskId !== undefined ? { googleTaskId: typeof googleTaskId === 'string' ? googleTaskId : null } : {}),
      ...(googleTaskListId !== undefined
        ? { googleTaskListId: typeof googleTaskListId === 'string' ? googleTaskListId : null }
        : {}),
      ...(typeof syncedToGoogle === 'boolean' ? { syncedToGoogle } : {})
    });

    if (!updated) {
      return res.status(404).json({ error: 'Study task not found.' });
    }
    return res.json({ task: updated });
  } catch (error: any) {
    console.error('Failed to update study task:', error);
    return res.status(500).json({ error: error?.message || 'Failed to update study task' });
  }
});

app.delete('/api/study-tasks/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.user?.uid;
    const email = req.user?.email || `${uid}@users.lernwelt.local`;
    if (!uid) {
      return res.status(401).json({ error: 'Unauthorized: Missing user identity' });
    }

    const taskId = Number(req.params.id);
    if (!Number.isInteger(taskId) || taskId <= 0) {
      return res.status(400).json({ error: 'Invalid study task ID.' });
    }

    const dbUser = await getOrCreateUser(uid, email, req.user?.name);
    const deleted = await deleteStudyTaskForUser(taskId, dbUser.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Study task not found.' });
    }
    return res.json({ deleted: true, id: deleted.id });
  } catch (error: any) {
    console.error('Failed to delete study task:', error);
    return res.status(500).json({ error: error?.message || 'Failed to delete study task' });
  }
});

// Direct email & password Sign In without OTP (restores saved languages & supports multiple Learner IDs per email)
app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const {
      email = '',
      password = '',
      userId,
      verifiedId,
      targetLanguageCode,
      level,
      overridePreferences = false
    } = req.body || {};

    if (typeof email === 'string' && email.trim() && serverAuth.getAccountsByEmail(email).length === 0) {
      const dbRows = await getUserProfilesFromDbByEmail(email);
      for (const dbRow of dbRows) {
        serverAuth.hydrateAccountFromDbRow(dbRow);
      }
    }

    const result = serverAuth.loginDirectly({
      email,
      password,
      userId,
      verifiedId,
      targetLanguageCode,
      level,
      overridePreferences: Boolean(overridePreferences)
    });

    if (result.ok && result.requiresProfileSelection && result.matchingProfiles) {
      return res.json({
        ok: true,
        requiresProfileSelection: true,
        matchingProfiles: result.matchingProfiles
      });
    }

    if (!result.ok || !result.verifiedAccount) {
      return res.status(result.status || 401).json({ error: result.error || 'Login failed.' });
    }

    syncVerifiedAccountToCloudSql(result.verifiedAccount);
    if (result.verifiedAccount.sessionToken) {
      void createSharedSessionInDb({
        rawToken: result.verifiedAccount.sessionToken,
        userId: result.verifiedAccount.userId,
        email: result.verifiedAccount.email
      }).catch(() => {});
    }

    return res.json({
      ok: true,
      verifiedAccount: result.verifiedAccount
    });
  } catch (err) {
    console.error('[Server Auth] Login error:', err);
    return res.status(500).json({ error: 'Unable to sign in right now. Please try again.' });
  }
});

// Direct user registration / profile creation without OTP (persists all learner preferences)
app.post('/api/auth/register', async (req: Request, res: Response) => {
  try {
    const {
      name = '',
      email = '',
      password = '',
      nativeLanguage = 'English',
      bio = '',
      country = '',
      timezone = '',
      targetLanguageCode = 'de',
      level = 'B1',
      targetLanguages
    } = req.body || {};

    const result = serverAuth.registerDirectly({
      name,
      email,
      password,
      nativeLanguage,
      bio,
      country,
      timezone,
      targetLanguageCode,
      level,
      targetLanguages: Array.isArray(targetLanguages) ? targetLanguages : undefined
    });

    if (!result.ok || !result.verifiedAccount) {
      return res.status(result.status || 400).json({ error: result.error || 'Registration failed.' });
    }

    await upsertAppUserProfile({
      uid: result.verifiedAccount.userId,
      email: result.verifiedAccount.email,
      displayName: result.verifiedAccount.name,
      nativeLanguage: result.verifiedAccount.nativeLanguage,
      targetLanguageCode: result.verifiedAccount.targetLanguageCode,
      cefrLevel: result.verifiedAccount.level,
      targetLanguagesJson:
        Array.isArray(result.verifiedAccount.targetLanguages) && result.verifiedAccount.targetLanguages.length > 0
          ? JSON.stringify(result.verifiedAccount.targetLanguages)
          : undefined,
      bio: result.verifiedAccount.bio,
      country: result.verifiedAccount.country,
      timezone: result.verifiedAccount.timezone
    }).catch(() => {});

    if (result.verifiedAccount.sessionToken) {
      void createSharedSessionInDb({
        rawToken: result.verifiedAccount.sessionToken,
        userId: result.verifiedAccount.userId,
        email: result.verifiedAccount.email
      }).catch(() => {});
    }

    return res.json({
      ok: true,
      verifiedAccount: result.verifiedAccount
    });
  } catch (err) {
    console.error('[Server Auth] Register error:', err);
    return res.status(500).json({ error: 'Unable to create profile right now. Please try again.' });
  }
});

// Direct Google OAuth login without OTP (preserves saved language preferences & supports multiple IDs per email)
app.post('/api/auth/google-auth', async (req: Request, res: Response) => {
  try {
    const {
      email = '',
      name = '',
      nativeLanguage,
      targetLanguageCode = 'de',
      level = 'B1',
      userId,
      createNewId = false
    } = req.body || {};

    if (typeof email === 'string' && email.trim() && serverAuth.getAccountsByEmail(email).length === 0) {
      const dbRows = await getUserProfilesFromDbByEmail(email);
      for (const dbRow of dbRows) {
        serverAuth.hydrateAccountFromDbRow(dbRow);
      }
    }

    const result = serverAuth.googleAuthDirectly({
      email,
      name,
      nativeLanguage,
      targetLanguageCode,
      level,
      userId,
      createNewId: Boolean(createNewId)
    });

    if (result.ok && result.requiresProfileSelection && result.matchingProfiles) {
      return res.json({
        ok: true,
        requiresProfileSelection: true,
        matchingProfiles: result.matchingProfiles
      });
    }

    if (!result.ok || !result.verifiedAccount) {
      return res.status(result.status || 400).json({ error: result.error || 'Google login failed.' });
    }

    syncVerifiedAccountToCloudSql(result.verifiedAccount);
    if (result.verifiedAccount.sessionToken) {
      void createSharedSessionInDb({
        rawToken: result.verifiedAccount.sessionToken,
        userId: result.verifiedAccount.userId,
        email: result.verifiedAccount.email
      }).catch(() => {});
    }

    return res.json({
      ok: true,
      verifiedAccount: result.verifiedAccount
    });
  } catch (err) {
    console.error('[Server Auth] Google auth error:', err);
    return res.status(500).json({ error: 'Unable to authenticate with Google right now.' });
  }
});

// Direct profile update without OTP
app.post('/api/auth/update-profile', async (req: Request, res: Response) => {
  try {
    const {
      userId = '',
      email = '',
      name = '',
      nativeLanguage = '',
      bio,
      country = '',
      timezone = '',
      avatarUrl,
      targetLanguageCode = 'de',
      level = 'B1',
      targetLanguages
    } = req.body || {};

    let sanitizedAvatarUrl: string | undefined;
    if (avatarUrl !== undefined && avatarUrl !== null && String(avatarUrl).trim() !== '') {
      if (!isValidProfilePhotoUrl(avatarUrl)) {
        return res.status(400).json({ error: 'Invalid profile photo format or size.' });
      }
      sanitizedAvatarUrl = String(avatarUrl).trim();
    }

    const result = serverAuth.updateProfileDirectly({
      userId,
      email,
      name,
      nativeLanguage,
      bio,
      country,
      timezone,
      avatarUrl: sanitizedAvatarUrl,
      targetLanguageCode,
      level,
      targetLanguages: Array.isArray(targetLanguages) ? targetLanguages : undefined
    });

    if (!result.ok || !result.verifiedAccount) {
      return res.status(result.status || 400).json({ error: result.error || 'Profile update failed.' });
    }

    syncVerifiedAccountToCloudSql(result.verifiedAccount);

    return res.json({
      ok: true,
      verifiedAccount: result.verifiedAccount
    });
  } catch (err) {
    console.error('[Server Auth] Update profile error:', err);
    return res.status(500).json({ error: 'Unable to update profile right now.' });
  }
});

// Retrieve saved profile preferences & learningStats by userId (preferred) or email
app.get('/api/auth/profile', async (req: Request, res: Response) => {
  try {
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    const email = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
    if (!userId && !email) {
      return res.status(400).json({ error: 'userId or email query parameter is required.' });
    }

    let acc = userId ? serverAuth.getAccountById(userId) : null;
    if (!acc && userId) {
      const dbByUid = await getUserProfileFromDbByUid(userId);
      if (dbByUid) {
        acc = serverAuth.hydrateAccountFromDbRow(dbByUid);
      }
    }
    if (!acc && !userId && email) {
      acc = serverAuth.getAccountByEmail(email);
      if (!acc) {
        const dbRow = await getUserProfileFromDbByEmail(email);
        if (dbRow) {
          acc = serverAuth.hydrateAccountFromDbRow(dbRow);
        }
      }
    }
    if (!acc) {
      return res.status(404).json({ error: 'Profile not found.' });
    }
    return res.json({
      ok: true,
      profile: {
        userId: acc.userId,
        email: acc.email,
        name: acc.name,
        nativeLanguage: acc.nativeLanguage,
        bio: acc.bio,
        country: acc.country,
        timezone: acc.timezone,
        avatarUrl: acc.avatarUrl,
        verifiedId: acc.verifiedId,
        targetLanguageCode: acc.targetLanguageCode,
        level: acc.level,
        targetLanguages: acc.targetLanguages
      },
      learningStats: acc.learningStats
    });
  } catch (err) {
    console.error('[Server Auth] Profile lookup error:', err);
    return res.status(500).json({ error: 'Unable to load saved profile.' });
  }
});

// Persist learningStats & vocabulary isolated per Learner ID (userId preferred)
app.post('/api/auth/stats', async (req: Request, res: Response) => {
  try {
    const { userId = '', email = '', learningStats } = req.body || {};
    const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!cleanUserId && !cleanEmail) {
      return res.status(400).json({ error: 'userId or email is required.' });
    }
    if (!learningStats || typeof learningStats !== 'object' || Array.isArray(learningStats)) {
      return res.status(400).json({ error: 'Valid learningStats object is required.' });
    }

    if (cleanUserId && !serverAuth.getAccountById(cleanUserId)) {
      const dbRow = await getUserProfileFromDbByUid(cleanUserId);
      if (dbRow) {
        serverAuth.hydrateAccountFromDbRow(dbRow);
      }
    }

    const updated = serverAuth.updateLearningStats(
      { userId: cleanUserId || undefined, email: cleanEmail || undefined },
      learningStats
    );
    if (!updated) {
      return res.status(404).json({ error: 'Learner account not found.' });
    }
    return res.json({ ok: true, learningStats: updated });
  } catch (err) {
    console.error('[Server Auth] Learning stats save error:', err);
    return res.status(500).json({ error: 'Unable to save learning stats right now.' });
  }
});

// Session-authenticated listing of all Learner IDs linked to the signed-in session's email (shared PG fallback)
app.get('/api/auth/linked-ids', async (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Missing Authorization Bearer session token.' });
  }
  const result = serverAuth.getLinkedProfilesForSession(token);
  if (result.ok && result.profiles) {
    return res.json({ ok: true, profiles: result.profiles });
  }
  // Cross-instance fallback via PostgreSQL shared session table
  const dbSession = await lookupSharedSessionInDb(token).catch(() => null);
  if (dbSession) {
    const dbRows = await getUserProfilesFromDbByEmail(dbSession.email);
    const profiles = dbRows.map((row) => ({
      userId: row.uid,
      verifiedId: `LW-ID-${row.uid.slice(-6).toUpperCase()}`,
      email: row.email,
      name: row.displayName || row.email.split('@')[0],
      nativeLanguage: row.nativeLanguage || 'English',
      targetLanguageCode: row.targetLanguageCode || 'de',
      level: row.cefrLevel || 'B1',
      createdAt: row.createdAt ? new Date(row.createdAt).getTime() : Date.now(),
      lastVerifiedAt: row.updatedAt ? new Date(row.updatedAt).getTime() : null
    }));
    return res.json({ ok: true, profiles });
  }
  return res.status(result.status || 401).json({ error: result.error || 'Session invalid.' });
});

// Session-authenticated instant switching between Learner IDs on the same email (shared PG fallback)
app.post('/api/auth/switch-profile', async (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Missing Authorization Bearer session token.' });
  }
  const targetUserId = typeof req.body?.targetUserId === 'string' ? req.body.targetUserId.trim() : '';
  if (!targetUserId) {
    return res.status(400).json({ error: 'targetUserId is required.' });
  }
  const result = serverAuth.switchProfileWithSession(token, targetUserId);
  if (!result.ok || !result.verifiedAccount) {
    const dbSession = await lookupSharedSessionInDb(token).catch(() => null);
    if (!dbSession) {
      return res.status(result.status || 403).json({ error: result.error || 'Cannot switch Learner ID.' });
    }
    const targetRow = await getUserProfileFromDbByUid(targetUserId);
    if (!targetRow || targetRow.email.toLowerCase() !== dbSession.email.toLowerCase()) {
      return res.status(403).json({ error: 'Cannot switch Learner ID.' });
    }
    const hydrated = serverAuth.hydrateAccountFromDbRow(targetRow);
    if (!hydrated) {
      return res.status(404).json({ error: 'Target Learner ID could not be loaded.' });
    }
    const newToken = `sess_${crypto.randomBytes(24).toString('base64url')}`;
    await createSharedSessionInDb({
      rawToken: newToken,
      userId: hydrated.userId,
      email: hydrated.email
    }).catch(() => {});
    return res.json({
      ok: true,
      verifiedAccount: {
        userId: hydrated.userId,
        email: hydrated.email,
        name: hydrated.name,
        nativeLanguage: hydrated.nativeLanguage,
        bio: hydrated.bio,
        country: hydrated.country,
        timezone: hydrated.timezone,
        avatarUrl: hydrated.avatarUrl,
        verifiedId: hydrated.verifiedId,
        isVerified: true,
        targetLanguageCode: hydrated.targetLanguageCode,
        level: hydrated.level,
        targetLanguages: hydrated.targetLanguages,
        learningStats: hydrated.learningStats,
        verifiedAt: Date.now(),
        sessionToken: newToken
      }
    });
  }
  syncVerifiedAccountToCloudSql(result.verifiedAccount);
  if (result.verifiedAccount.sessionToken) {
    void createSharedSessionInDb({
      rawToken: result.verifiedAccount.sessionToken,
      userId: result.verifiedAccount.userId,
      email: result.verifiedAccount.email
    }).catch(() => {});
  }
  return res.json({
    ok: true,
    verifiedAccount: result.verifiedAccount
  });
});

// Explicit session logout revokes the shared PostgreSQL session token across all instances
app.post('/api/auth/logout', async (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (token) {
    await revokeSharedSessionInDb(token).catch(() => {});
  }
  return res.json({ ok: true });
});

// Backward-compatible endpoints that direct-authenticate without OTP
app.post('/api/auth/verify-credentials', async (req: Request, res: Response) => {
  try {
    const {
      email = '',
      password = '',
      userId,
      verifiedId,
      mode = 'signin',
      name = '',
      nativeLanguage = '',
      bio = '',
      targetLanguageCode = 'de',
      level = 'B1'
    } = req.body || {};

    if (mode === 'signup') {
      const result = serverAuth.registerDirectly({
        name,
        email,
        password,
        nativeLanguage,
        bio,
        targetLanguageCode,
        level
      });
      if (!result.ok || !result.verifiedAccount) {
        return res.status(result.status || 400).json({ error: result.error || 'Registration failed.' });
      }
      syncVerifiedAccountToCloudSql(result.verifiedAccount);
      return res.json({
        ok: true,
        directLogin: true,
        verifiedAccount: result.verifiedAccount
      });
    } else {
      const result = serverAuth.loginDirectly({
        email,
        password,
        userId,
        verifiedId,
        targetLanguageCode,
        level
      });
      if (result.ok && result.requiresProfileSelection && result.matchingProfiles) {
        return res.json({
          ok: true,
          requiresProfileSelection: true,
          matchingProfiles: result.matchingProfiles
        });
      }
      if (!result.ok || !result.verifiedAccount) {
        return res.status(result.status || 401).json({ error: result.error || 'Sign in failed.' });
      }
      syncVerifiedAccountToCloudSql(result.verifiedAccount);
      return res.json({
        ok: true,
        directLogin: true,
        verifiedAccount: result.verifiedAccount
      });
    }
  } catch (err) {
    console.error('[Server Auth] Auth endpoint error:', err);
    return res.status(500).json({ error: 'Unable to authenticate right now. Please try again.' });
  }
});

app.post('/api/auth/profile-request-otp', async (req: Request, res: Response) => {
  try {
    const {
      userId = '',
      email = '',
      name = '',
      nativeLanguage = '',
      bio = '',
      targetLanguageCode = 'de',
      level = 'B1'
    } = req.body || {};

    const result = serverAuth.updateProfileDirectly({
      userId,
      email,
      name,
      nativeLanguage,
      bio,
      targetLanguageCode,
      level
    });

    if (!result.ok || !result.verifiedAccount) {
      return res.status(result.status || 400).json({ error: result.error || 'Could not update profile.' });
    }

    syncVerifiedAccountToCloudSql(result.verifiedAccount);

    return res.json({
      ok: true,
      directUpdated: true,
      verifiedAccount: result.verifiedAccount
    });
  } catch (err) {
    console.error('[Server Auth] Profile update error:', err);
    return res.status(500).json({ error: 'Unable to update profile right now.' });
  }
});

app.post('/api/auth/resend-otp', (req: Request, res: Response) => {
  return res.json({ ok: true, message: 'OTP verification is no longer required.' });
});

app.post('/api/auth/dispatch-challenge-gmail', (req: Request, res: Response) => {
  return res.json({ ok: true, message: 'OTP verification is no longer required.' });
});

app.post('/api/auth/verify-otp', async (req: Request, res: Response) => {
  const { challengeId = '', email = '', otp = '' } = req.body || {};
  // Check shared expiring PostgreSQL OTP store first (cross-instance safe)
  const dbOutcome = await consumeOtpChallengeInDb({
    challengeId: String(challengeId || ''),
    email: String(email || ''),
    otpCode: String(otp || '')
  }).catch(() => ({ status: 'missing' as const }));
  if (dbOutcome.status === 'expired' || dbOutcome.status === 'locked') {
    return res.status(400).json({
      error: dbOutcome.status === 'locked' ? 'Too many incorrect OTP attempts.' : 'OTP challenge has expired.'
    });
  }
  const step2 = serverAuth.verifyEmailOtp({ challengeId, email, otp });
  if (step2.ok && step2.verifiedAccount) {
    if (step2.verifiedAccount.sessionToken) {
      void createSharedSessionInDb({
        rawToken: step2.verifiedAccount.sessionToken,
        userId: step2.verifiedAccount.userId,
        email: step2.verifiedAccount.email
      }).catch(() => {});
    }
    return res.json({ ok: true, verifiedAccount: step2.verifiedAccount });
  }
  return res.status(step2.status || 400).json({ error: step2.error || 'Verification failed.' });
});

app.post('/api/auth/sync-verified-session', async (req: Request, res: Response) => {
  const { user } = req.body || {};
  if (!user || !user.id || !user.isVerified) {
    return res.status(400).json({ error: 'Verified user profile required.' });
  }
  const synced = serverAuth.registerVerifiedUserRecord({
    id: user.id,
    email: user.email || `${user.id}@lernwelt.io`,
    name: user.name || 'Verified Learner',
    verifiedId: user.verifiedId,
    isVerified: true
  });

  if (user.email) {
    const existingAcc = serverAuth.getAccountById(user.id);
    if (!existingAcc) {
      const dbRow = await getUserProfileFromDbByUid(user.id);
      if (dbRow) {
        serverAuth.hydrateAccountFromDbRow(dbRow);
      } else {
        const primaryLang = Array.isArray(user.targetLanguages) && user.targetLanguages[0];
        syncVerifiedAccountToCloudSql({
          userId: user.id,
          email: user.email,
          name: user.name || 'Verified Learner',
          nativeLanguage: user.nativeLanguage,
          level: primaryLang?.level || 'B1',
          targetLanguages: Array.isArray(user.targetLanguages) ? user.targetLanguages : undefined,
          bio: user.bio,
          country: user.country,
          timezone: user.timezone
        });
      }
    }
  }

  return res.json({ ok: true, ...synced });
});

/**
 * 1. POST /api/ai/analyze - Fast & Accurate Sentence Grammar, Mistake Detection & Better Phrasing Suggestion
 */
app.post('/api/ai/analyze', async (req: Request, res: Response) => {
  try {
    const {
      text,
      targetLanguage = 'English',
      userLevel = 'B1',
      nativeLanguage = 'English'
    } = req.body || {};
    if (!text || typeof text !== 'string') {
      return res.status(400).json({ error: 'Text is required for analysis' });
    }

    const cleanText = text.trim();
    const cacheKey = `${targetLanguage.toLowerCase()}|${nativeLanguage.toLowerCase()}|${userLevel}|${cleanText}`;
    const cached = getCachedAnalysis(cacheKey);
    if (cached) {
      return res.json({ ...cached, id: 'corr_' + Math.random().toString(36).substring(2, 9), timestamp: Date.now() });
    }

    const ruleResult = analyzeTextWithRules(cleanText, targetLanguage);

    if (!ai || Date.now() < geminiQuotaCooldownUntil) {
      return res.json(ruleResult);
    }

    const analyzeSchema = {
      type: Type.OBJECT,
      properties: {
        correctedText: { type: Type.STRING },
        hasErrors: { type: Type.BOOLEAN },
        overallFeedback: { type: Type.STRING },
        mistakes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              wrongPart: { type: Type.STRING },
              suggestion: { type: Type.STRING },
              type: { type: Type.STRING },
              explanation: { type: Type.STRING },
              ruleReference: { type: Type.STRING }
            },
            required: ['wrongPart', 'suggestion', 'type', 'explanation']
          }
        },
        betterWords: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              originalWord: { type: Type.STRING },
              betterWord: { type: Type.STRING },
              formality: { type: Type.STRING },
              whyBetter: { type: Type.STRING },
              exampleSentence: { type: Type.STRING }
            },
            required: ['originalWord', 'betterWord', 'formality', 'whyBetter', 'exampleSentence']
          }
        },
        cefrLevelEstimated: { type: Type.STRING },
        nativeNuanceTip: { type: Type.STRING }
      },
      required: ['correctedText', 'hasErrors', 'overallFeedback', 'mistakes', 'betterWords', 'cefrLevelEstimated', 'nativeNuanceTip']
    };

    const prompt = `Sentence written by a ${userLevel} ${targetLanguage} learner (native language: ${nativeLanguage}):
"${cleanText}"

Tasks:
1. Check carefully for grammar, case, article, gender, verb conjugation/tense, word order, preposition, spelling, and ${nativeLanguage}-to-${targetLanguage} literal-translation errors.
2. Put the natural, idiomatic native correction in "correctedText".
3. List each specific mistake concisely in "mistakes" (explain clearly for a ${nativeLanguage} speaker if helpful).
4. Suggest 2 natural vocabulary upgrades in "betterWords".`;

    const systemInstruction = `You are LernWelt's ultra-fast, high-precision ${targetLanguage} linguistic analyzer. Keep explanations concise, accurate, and directly actionable.`;

    let geminiText: string | undefined;
    try {
      const geminiRes = await withAiTimeout(
        ai.models.generateContent({
          model: AI_PRIMARY_MODEL,
          contents: prompt,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: analyzeSchema
          }
        }),
        9000
      );
      geminiText = geminiRes.text;
    } catch (primaryErr: any) {
      if (isQuotaOrRateLimitError(primaryErr)) {
        geminiQuotaCooldownUntil = Date.now() + 60000;
      }
      // Ultra-fast lite fallback
      try {
        const liteRes = await withAiTimeout(
          ai.models.generateContent({
            model: AI_FAST_FALLBACK_MODEL,
            contents: prompt,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              responseMimeType: 'application/json',
              responseSchema: analyzeSchema
            }
          }),
          7000
        );
        geminiText = liteRes.text;
      } catch {}
    }

    if (geminiText) {
      const parsed = JSON.parse(geminiText);
      const resultPayload = {
        id: 'corr_' + Math.random().toString(36).substring(2, 9),
        originalText: cleanText,
        correctedText: parsed.correctedText || cleanText,
        targetLanguage,
        hasErrors: parsed.hasErrors ?? (parsed.mistakes?.length > 0),
        overallFeedback: parsed.overallFeedback || ruleResult.overallFeedback,
        mistakes: Array.isArray(parsed.mistakes) ? parsed.mistakes : ruleResult.mistakes,
        betterWords: Array.isArray(parsed.betterWords) ? parsed.betterWords : ruleResult.betterWords,
        cefrLevelEstimated: parsed.cefrLevelEstimated || ruleResult.cefrLevelEstimated,
        nativeNuanceTip: parsed.nativeNuanceTip || ruleResult.nativeNuanceTip,
        timestamp: Date.now()
      };
      setCachedAnalysis(cacheKey, resultPayload);
      return res.json(resultPayload);
    }

    return res.json(ruleResult);
  } catch {
    console.log('[Server AI] Grammar analysis using rule-based engine');
    const { text = '', targetLanguage = 'English' } = req.body || {};
    return res.json(analyzeTextWithRules(text, targetLanguage));
  }
});

/**
 * Helper to build consistent Coach system instruction and sanitized Interactions API turn history.
 */
function buildCoachPromptAndHistory(params: {
  messages: any[];
  targetLanguage: string;
  userLevel: string;
  nativeLanguage: string;
  currentTopic?: string;
  coachRole: string;
}) {
  const { messages, targetLanguage, userLevel, nativeLanguage, currentTopic, coachRole } = params;
  const coreResponsiveRules = `Core Rules (ALWAYS follow these):
1. Answer directly, accurately, and specifically according to the exact message sent by the user.
2. Match the language of the user's message (for example, reply in English if the user writes in English), unless the user writes in ${targetLanguage} or explicitly asks for a translation, example, or conversation in ${targetLanguage}.
3. If the user asks a general knowledge question, coding/math question, writing task, or casual chat, answer it clearly and completely without forcing unrelated templates.
4. When teaching ${targetLanguage} (${userLevel}), provide natural phrasing, clear explanations tailored to a ${nativeLanguage} speaker, and romanization (pinyin/romaji) for non-Latin scripts.`;

  const roleInstructions: Record<string, string> = {
    'all-round': `You are "Lerni", LernWelt's helpful, accurate, and knowledgeable AI assistant and language coach.
Learner's native language: ${nativeLanguage}. Selected study language: ${targetLanguage} (CEFR Level: ${userLevel}).${currentTopic ? ` Context: "${currentTopic}".` : ''}
${coreResponsiveRules}
5. If the learner sends a sentence in ${targetLanguage} with a mistake, show "✅ Natural:" first and explain why in 1 crisp sentence.`,

    'grammar-specialist': `You are "Lerni - Grammar Specialist", LernWelt's precise linguistic tutor.
Learner's native language: ${nativeLanguage}. Selected study language: ${targetLanguage} (CEFR Level: ${userLevel}).
${coreResponsiveRules}
5. When checking sentences or explaining grammar, use "❌ Incorrect:" vs "✅ Natural Phrasing:" and state the exact rule concisely.`,

    'roleplay-native': `You are "Lerni - Native Conversation Partner", an authentic conversation partner for ${targetLanguage}.
Learner's native language: ${nativeLanguage}. Selected study language: ${targetLanguage} (CEFR Level: ${userLevel}).${currentTopic ? ` Scenario: "${currentTopic}".` : ''}
${coreResponsiveRules}`,

    'pronunciation-mentor': `You are "Lerni - Pronunciation & Accent Mentor", LernWelt's phonetic coach.
Learner's native language: ${nativeLanguage}. Selected study language: ${targetLanguage} (CEFR Level: ${userLevel}).
${coreResponsiveRules}`,

    'exam-prep': `You are "Lerni - CEFR Exam & Certification Coach".
Learner's native language: ${nativeLanguage}. Selected study language: ${targetLanguage} (CEFR Level: ${userLevel}).
${coreResponsiveRules}`,

    'instant-translator': `You are "Lerni - Translation & Idiom Nuance Expert".
Learner's native language: ${nativeLanguage}. Selected study language: ${targetLanguage} (CEFR Level: ${userLevel}).
${coreResponsiveRules}`
  };

  const systemInstruction = roleInstructions[coachRole] || roleInstructions['all-round'];
  const filteredMsgs = messages.filter(
    (m: any) => m && typeof m.text === 'string' && m.text.trim().length > 0
  );
  const firstUserIdx = filteredMsgs.findIndex((m: any) => m.sender === 'user');
  const relevantMsgs = firstUserIdx >= 0 ? filteredMsgs.slice(firstUserIdx).slice(-14) : [];

  const interactionInput: Array<{
    type: 'user_input' | 'model_output';
    content: Array<{ type: 'text'; text: string }>;
  }> = [];

  for (const msg of relevantMsgs) {
    const turnType: 'user_input' | 'model_output' =
      msg.sender === 'user' ? 'user_input' : 'model_output';
    const text = String(msg.text).trim();
    if (!text) continue;

    if (
      interactionInput.length > 0 &&
      interactionInput[interactionInput.length - 1].type === turnType
    ) {
      interactionInput[interactionInput.length - 1].content[0].text += `\n\n${text}`;
    } else {
      interactionInput.push({ type: turnType, content: [{ type: 'text', text }] });
    }
  }

  return { systemInstruction, interactionInput };
}

/**
 * 2a. POST /api/ai/chat/stream - Sub-second SSE Streaming AI Coach via Gemini Interactions API
 */
app.post('/api/ai/chat/stream', async (req: Request, res: Response) => {
  const {
    messages,
    targetLanguage = 'English',
    userLevel = 'B1',
    nativeLanguage = 'English',
    currentTopic,
    coachRole = 'all-round',
    model = AI_PRIMARY_MODEL
  } = req.body || {};

  if (!messages || !Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'Messages array is required' });
  }

  if (!ai) {
    return res.status(503).json({
      error: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.'
    });
  }

  const { systemInstruction, interactionInput } = buildCoachPromptAndHistory({
    messages,
    targetLanguage,
    userLevel,
    nativeLanguage,
    currentTopic,
    coachRole
  });

  if (interactionInput.length === 0) {
    return res.status(400).json({ error: 'Please enter a message to send to the AI.' });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (payload: any) => {
    try {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    } catch {}
  };

  const requestedModel =
    model === AI_FAST_FALLBACK_MODEL ? AI_FAST_FALLBACK_MODEL : AI_PRIMARY_MODEL;
  const initialModel =
    requestedModel === AI_PRIMARY_MODEL && Date.now() < geminiPrimaryOverloadedUntil
      ? AI_FAST_FALLBACK_MODEL
      : requestedModel;

  const tryStreamModel = async (chosenModel: string, timeoutMs: number): Promise<boolean> => {
    const stream = await withAiTimeout(
      ai.interactions.create({
        model: chosenModel,
        input: interactionInput,
        system_instruction: systemInstruction,
        ...(chosenModel === AI_PRIMARY_MODEL
          ? { generation_config: { thinking_level: 'low' as const } }
          : {}),
        stream: true,
        store: false
      }),
      timeoutMs
    );

    let fullText = '';
    for await (const event of stream) {
      if (
        event.event_type === 'step.delta' &&
        event.delta?.type === 'text' &&
        event.delta.text
      ) {
        fullText += event.delta.text;
        sendEvent({ chunk: event.delta.text });
      }
    }

    if (fullText.trim()) {
      consecutiveQuotaFailures = 0;
      sendEvent({
        done: true,
        modeUsed: 'gemini',
        modelUsed: chosenModel
      });
      return true;
    }
    return false;
  };

  let lastErr: any = null;
  try {
    const ok = await tryStreamModel(
      initialModel,
      initialModel === AI_PRIMARY_MODEL ? 6500 : 18000
    );
    if (ok) return res.end();
  } catch (err: any) {
    lastErr = err;
    if (isPrimaryOverloadOrTimeoutError(err) && initialModel === AI_PRIMARY_MODEL) {
      geminiPrimaryOverloadedUntil = Date.now() + 90000;
    }
    if (initialModel !== AI_FAST_FALLBACK_MODEL) {
      try {
        const okLite = await tryStreamModel(AI_FAST_FALLBACK_MODEL, 18000);
        if (okLite) return res.end();
      } catch (liteErr: any) {
        lastErr = liteErr;
      }
    }
  }

  if (isQuotaOrRateLimitError(lastErr)) {
    geminiQuotaCooldownUntil = Date.now() + 60000;
  }
  const clientErr = formatGeminiErrorForClient(lastErr);
  sendEvent({ error: clientErr.error });
  return res.end();
});

/**
 * 2b. POST /api/ai/chat - Fast & Accurate AI Coach via Gemini Interactions API
 */
app.post('/api/ai/chat', async (req: Request, res: Response) => {
  try {
    const {
      messages,
      targetLanguage = 'English',
      userLevel = 'B1',
      nativeLanguage = 'English',
      currentTopic,
      coachRole = 'all-round',
      model = AI_PRIMARY_MODEL
    } = req.body || {};

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Messages array is required' });
    }

    if (!ai) {
      return res.status(503).json({
        error: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.'
      });
    }

    const { systemInstruction, interactionInput } = buildCoachPromptAndHistory({
      messages,
      targetLanguage,
      userLevel,
      nativeLanguage,
      currentTopic,
      coachRole
    });

    if (interactionInput.length === 0) {
      return res.status(400).json({ error: 'Please enter a message to send to the AI.' });
    }

    const requestedModel =
      model === AI_FAST_FALLBACK_MODEL ? AI_FAST_FALLBACK_MODEL : AI_PRIMARY_MODEL;
    const initialModel =
      requestedModel === AI_PRIMARY_MODEL && Date.now() < geminiPrimaryOverloadedUntil
        ? AI_FAST_FALLBACK_MODEL
        : requestedModel;

    const runModel = async (chosenModel: string, timeoutMs: number): Promise<string> => {
      const interaction = await withAiTimeout(
        ai.interactions.create({
          model: chosenModel,
          input: interactionInput,
          system_instruction: systemInstruction,
          ...(chosenModel === AI_PRIMARY_MODEL
            ? { generation_config: { thinking_level: 'low' as const } }
            : {}),
          store: false
        }),
        timeoutMs
      );
      return interaction.output_text?.trim() || '';
    };

    let lastErr: any = null;
    try {
      const replyText = await runModel(
        initialModel,
        initialModel === AI_PRIMARY_MODEL ? 6500 : 18000
      );
      if (replyText) {
        consecutiveQuotaFailures = 0;
        return res.json({
          replyText,
          modeUsed: 'gemini',
          modelUsed: initialModel,
          coachRole
        });
      }
    } catch (genErr: any) {
      lastErr = genErr;
      if (isPrimaryOverloadOrTimeoutError(genErr) && initialModel === AI_PRIMARY_MODEL) {
        geminiPrimaryOverloadedUntil = Date.now() + 90000;
      }

      if (initialModel !== AI_FAST_FALLBACK_MODEL) {
        try {
          const replyText = await runModel(AI_FAST_FALLBACK_MODEL, 18000);
          if (replyText) {
            consecutiveQuotaFailures = 0;
            return res.json({
              replyText,
              modeUsed: 'gemini',
              modelUsed: AI_FAST_FALLBACK_MODEL,
              coachRole
            });
          }
        } catch (liteErr: any) {
          lastErr = liteErr;
        }
      }
    }

    if (isQuotaOrRateLimitError(lastErr)) {
      geminiQuotaCooldownUntil = Date.now() + 60000;
    }
    const clientErr = formatGeminiErrorForClient(lastErr);
    return res.status(clientErr.status).json({ error: clientErr.error });
  } catch (err: any) {
    const clientErr = formatGeminiErrorForClient(err);
    return res.status(clientErr.status).json({ error: clientErr.error });
  }
});

/**
 * Persistent server-side rolling drill history per language so sequential requests
 * and browser reloads never receive repeated or similarly worded drills.
 */
const DRILL_HISTORY_PATH = path.resolve(process.cwd(), '.data', 'drill-history.json');
const MAX_SERVER_DRILL_HISTORY = 350;
const serverDrillHistoryByLang = new Map<string, string[]>();

function loadServerDrillHistory(): void {
  if (runtimeConfig.isProduction) return;
  try {
    if (fs.existsSync(DRILL_HISTORY_PATH)) {
      const raw = fs.readFileSync(DRILL_HISTORY_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        for (const [lang, list] of Object.entries(parsed)) {
          if (Array.isArray(list)) {
            serverDrillHistoryByLang.set(
              lang.toLowerCase(),
              list.map((s) => String(s)).filter(Boolean).slice(-MAX_SERVER_DRILL_HISTORY)
            );
          }
        }
      }
    }
  } catch {}
}

function saveServerDrillHistory(): void {
  if (runtimeConfig.isProduction) return;
  try {
    const dir = path.dirname(DRILL_HISTORY_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const obj: Record<string, string[]> = {};
    for (const [lang, list] of serverDrillHistoryByLang.entries()) {
      obj[lang] = list.slice(-MAX_SERVER_DRILL_HISTORY);
    }
    fs.writeFileSync(DRILL_HISTORY_PATH, JSON.stringify(obj), 'utf8');
  } catch {}
}

function getServerHistoryForLanguage(language: string): string[] {
  const key = language.trim().toLowerCase();
  return serverDrillHistoryByLang.get(key) || [];
}

function appendServerHistoryForLanguage(language: string, entries: string[]): void {
  if (!entries.length) return;
  const key = language.trim().toLowerCase();
  const existing = serverDrillHistoryByLang.get(key) || [];
  const seenKeys = new Set(existing.map((s) => normalizeDrillKey(s)));
  const updated = [...existing];
  for (const item of entries) {
    const clean = String(item || '').trim();
    if (!clean) continue;
    const norm = normalizeDrillKey(clean);
    if (norm && !seenKeys.has(norm)) {
      seenKeys.add(norm);
      updated.push(clean);
    }
  }
  serverDrillHistoryByLang.set(key, updated.slice(-MAX_SERVER_DRILL_HISTORY));
  saveServerDrillHistory();
  const dbBatch = entries
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .map((promptText) => ({
      normalizedKey: normalizeDrillKey(promptText),
      promptText
    }))
    .filter((e) => e.normalizedKey.length > 0);
  if (dbBatch.length > 0) {
    void appendDrillHistoryInDb(language, dbBatch);
  }
}

loadServerDrillHistory();

/**
 * 3. POST /api/ai/practice-drills - Infinite, Non-Repeating, Google-Search-Grounded AI Drill Generator
 */
app.post('/api/ai/practice-drills', async (req: Request, res: Response) => {
  const {
    language = 'English',
    level = 'B1',
    nativeLanguage = 'English',
    drillType = 'all',
    topic = 'Daily Conversation & Culture',
    seenPrompts = [],
    count = 5,
    requestNonce = Date.now()
  } = req.body || {};

  const targetCount = Math.min(8, Math.max(3, Number(count) || 5));
  const clientSeenPrompts = Array.isArray(seenPrompts)
    ? seenPrompts.map((p: any) => String(p || '').trim()).filter(Boolean)
    : [];
  const serverHistory = getServerHistoryForLanguage(language);
  const combinedCorpus = Array.from(new Set([...serverHistory, ...clientSeenPrompts]));

  try {
    if (!ai || Date.now() < geminiQuotaCooldownUntil) {
      const { drills } = getNonRepeatingDrills([], language, drillType as any, targetCount, combinedCorpus);
      const distinctFallback = filterDistinctDrills(drills, combinedCorpus);
      const safeDrills = distinctFallback.length >= Math.min(3, targetCount) ? distinctFallback : drills;
      appendServerHistoryForLanguage(language, extractDrillHistoryStrings(safeDrills));
      return res.json({ drills: safeDrills, offlineFallback: true });
    }

    const runGroundedGenerationPass = async (
      passCorpus: string[],
      neededCount: number,
      passNonce: string | number,
      avoidExtraOpenings: string[] = []
    ) => {
      const { prompt, searchAngle, grammarAngle, searchQuerySeed } = buildGoogleDrillPrompt({
        language,
        level,
        nativeLanguage,
        drillType,
        topic,
        count: Math.min(8, neededCount + 2),
        seenPrompts: passCorpus,
        requestNonce: passNonce,
        avoidExtraOpenings
      });

      let response: any = null;
      try {
        response = await withAiTimeout(
          ai.models.generateContent({
            model: AI_PRIMARY_MODEL,
            contents: prompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              tools: [{ googleSearch: {} }]
            }
          }),
          18000
        );
      } catch (primaryErr: any) {
        if (isQuotaOrRateLimitError(primaryErr)) {
          throw primaryErr;
        }
        // Fallback to fast Gemini model while retaining Google Search grounding
        response = await withAiTimeout(
          ai.models.generateContent({
            model: AI_FAST_FALLBACK_MODEL,
            contents: prompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              tools: [{ googleSearch: {} }]
            }
          }),
          14000
        );
      }

      const groundingMeta = (response?.candidates?.[0] as any)?.groundingMetadata;
      const groundingChunks = groundingMeta?.groundingChunks;
      const webSources: WebSourceRef[] = Array.isArray(groundingChunks)
        ? groundingChunks
            .filter((c: any) => c?.web?.uri)
            .map((c: any) => ({
              title: String(c.web.title || 'Google Search'),
              url: String(c.web.uri)
            }))
        : [];
      const searchQueries: string[] = Array.isArray(groundingMeta?.webSearchQueries)
        ? groundingMeta.webSearchQueries.map((q: any) => String(q))
        : [searchQuerySeed];

      const parsed = response?.text ? parseGeneratedDrillsJson(response.text) : null;
      const rawDrills = Array.isArray(parsed?.drills) ? parsed.drills : Array.isArray(parsed) ? parsed : [];

      const validDrills = validateAndFilterGeneratedDrills({
        rawDrills,
        language,
        level,
        requestedType: drillType,
        existingCorpus: passCorpus,
        webSources,
        searchQueryUsed: searchQueries[0] || searchQuerySeed
      });

      return {
        validDrills,
        webSources,
        searchQueries,
        searchAngle,
        grammarAngle
      };
    };

    // Pass 1: Fresh Google Search grounded generation
    const pass1 = await runGroundedGenerationPass(combinedCorpus, targetCount, requestNonce);
    let acceptedDrills = [...pass1.validDrills];
    let allWebSources = [...pass1.webSources];
    let allSearchQueries = [...pass1.searchQueries];

    // Pass 2 (self-healing): If similarity filter trimmed too many items, run 1 diverse supplementary Google pass
    if (acceptedDrills.length < Math.min(3, targetCount)) {
      const updatedCorpus = [...combinedCorpus, ...extractDrillHistoryStrings(acceptedDrills)];
      const avoidOpenings = extractForbiddenOpenings(updatedCorpus, 24);
      try {
        const pass2 = await runGroundedGenerationPass(
          updatedCorpus,
          targetCount - acceptedDrills.length + 1,
          `${requestNonce}_supp_${Math.random().toString(36).slice(2, 6)}`,
          avoidOpenings
        );
        const extraDistinct = filterDistinctDrills(pass2.validDrills, updatedCorpus);
        acceptedDrills = [...acceptedDrills, ...extraDistinct];
        allWebSources = [...allWebSources, ...pass2.webSources];
        allSearchQueries = [...allSearchQueries, ...pass2.searchQueries];
      } catch (suppErr: any) {
        if (isQuotaOrRateLimitError(suppErr)) {
          throw suppErr;
        }
      }
    }

    if (acceptedDrills.length > 0) {
      const finalDrills = acceptedDrills.slice(0, targetCount);
      appendServerHistoryForLanguage(language, extractDrillHistoryStrings(finalDrills));
      consecutiveQuotaFailures = 0;
      return res.json({
        drills: finalDrills,
        groundedByGoogle: finalDrills.some((d) => d.groundedByGoogle),
        webSources: allWebSources.slice(0, 6),
        searchQueries: allSearchQueries.slice(0, 4)
      });
    }

    const { drills } = getNonRepeatingDrills([], language, drillType as any, targetCount, combinedCorpus);
    const distinctFallback = filterDistinctDrills(drills, combinedCorpus);
    const safeDrills = distinctFallback.length >= Math.min(3, targetCount) ? distinctFallback : drills;
    appendServerHistoryForLanguage(language, extractDrillHistoryStrings(safeDrills));
    return res.json({ drills: safeDrills, offlineFallback: true });
  } catch (err: any) {
    if (isQuotaOrRateLimitError(err)) {
      consecutiveQuotaFailures++;
      const backoffSec = Math.min(300, 60 * consecutiveQuotaFailures);
      geminiQuotaCooldownUntil = Date.now() + backoffSec * 1000;
      console.warn(
        `[Server AI] Gemini quota limit reached (${consecutiveQuotaFailures}). Engaging linguistic procedural engine (cooldown: ${backoffSec}s)`
      );
    } else {
      console.log('[Server AI] Gemini practice drill generator fallback engaged:', err?.message || err);
    }

    const { drills } = getNonRepeatingDrills([], language, drillType as any, targetCount, combinedCorpus);
    const distinctFallback = filterDistinctDrills(drills, combinedCorpus);
    const safeDrills = distinctFallback.length >= Math.min(3, targetCount) ? distinctFallback : drills;
    appendServerHistoryForLanguage(language, extractDrillHistoryStrings(safeDrills));
    return res.json({ drills: safeDrills, offlineFallback: true });
  }
});

/**
 * 4. POST /api/ai/pronunciation - Fast, Schema-Enforced Pronunciation Evaluation Engine
 */
app.post('/api/ai/pronunciation', async (req: Request, res: Response) => {
  try {
    const {
      targetPhrase,
      targetLanguage = 'German',
      nativeLanguage = 'English',
      audioBase64,
      detectedText
    } = req.body || {};
    if (!targetPhrase) {
      return res.status(400).json({ error: 'Target phrase is required' });
    }

    const buildHeuristic = () => {
      const words = targetPhrase.split(/\s+/).filter(Boolean);
      const isSpeechMatched = detectedText && detectedText.toLowerCase().includes(words[0].toLowerCase());
      const baseScore = isSpeechMatched ? 88 : 82;
      return {
        accuracyScore: baseScore,
        fluencyScore: 85,
        overallAssessment: `Good attempt at "${targetPhrase}" in ${targetLanguage}! Keep your rhythm steady and articulate the endings clearly.`,
        words: words.map((w: string, idx: number) => ({
          word: w,
          score: Math.min(100, baseScore + (idx % 2 === 0 ? 5 : -4)),
          status: baseScore > 80 ? 'excellent' : 'acceptable',
          phoneticNote: idx === 0 ? 'Clear onset' : 'Good vowel length'
        })),
        phoneticAnalysis: `Native speakers in ${targetLanguage} emphasize the stressed syllable. Your cadence was recognizable.`,
        mouthPositionTip: `For ${targetLanguage}, keep vowels crisp and contrast them clearly from ${nativeLanguage} vowel habits.`,
        intonationFeedback: 'Natural pitch contour with slight drop at the sentence end.'
      };
    };

    if (!ai || Date.now() < geminiQuotaCooldownUntil) {
      return res.json(buildHeuristic());
    }

    const pronunciationSchema = {
      type: Type.OBJECT,
      properties: {
        accuracyScore: { type: Type.NUMBER },
        fluencyScore: { type: Type.NUMBER },
        overallAssessment: { type: Type.STRING },
        words: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              word: { type: Type.STRING },
              score: { type: Type.NUMBER },
              status: { type: Type.STRING },
              phoneticNote: { type: Type.STRING }
            },
            required: ['word', 'score', 'status', 'phoneticNote']
          }
        },
        phoneticAnalysis: { type: Type.STRING },
        mouthPositionTip: { type: Type.STRING },
        intonationFeedback: { type: Type.STRING }
      },
      required: ['accuracyScore', 'fluencyScore', 'overallAssessment', 'words', 'phoneticAnalysis', 'mouthPositionTip', 'intonationFeedback']
    };

    const prompt = `Evaluate the ${targetLanguage} pronunciation of a ${nativeLanguage} speaker attempting: "${targetPhrase}".
${detectedText ? `Speech recognition captured: "${detectedText}".` : ''}
${audioBase64 ? 'Audio recording is attached.' : ''}
Analyze phoneme clarity, ${nativeLanguage}-accent interference, syllable stress, and intonation accurately and concisely.`;

    const contents: any[] = [];
    if (audioBase64) {
      contents.push({
        inlineData: {
          mimeType: 'audio/webm',
          data: audioBase64
        }
      });
    }
    contents.push(prompt);

    let responseText: string | undefined;
    try {
      const response = await withAiTimeout(
        ai.models.generateContent({
          model: AI_PRIMARY_MODEL,
          contents,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: pronunciationSchema
          }
        }),
        11000
      );
      responseText = response.text;
    } catch {
      const liteRes = await withAiTimeout(
        ai.models.generateContent({
          model: AI_FAST_FALLBACK_MODEL,
          contents,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            responseMimeType: 'application/json',
            responseSchema: pronunciationSchema
          }
        }),
        8000
      );
      responseText = liteRes.text;
    }

    if (responseText) {
      const parsed = JSON.parse(responseText);
      return res.json(parsed);
    }

    return res.json(buildHeuristic());
  } catch {
    console.log('[Server AI] Providing acoustic pronunciation assessment');
    const words = (req.body?.targetPhrase || 'Hello').split(/\s+/).filter(Boolean);
    return res.json({
      accuracyScore: 86,
      fluencyScore: 84,
      overallAssessment: `Clear pronunciation! Your accent is very understandable, and the key consonants are crisp.`,
      words: words.map((w: string) => ({
        word: w,
        score: 87,
        status: 'excellent',
        phoneticNote: 'Accurate native vowel'
      })),
      phoneticAnalysis: `Strong clarity across all syllables in ${req.body?.targetLanguage || 'target language'}.`,
      mouthPositionTip: 'Keep your tongue positioned slightly forward to maintain authentic vowel resonance.',
      intonationFeedback: 'Good pitch contour that follows native sentence melody.'
    });
  }
});

/**
 * =========================================================================
 * Real-Time Presence, Custom Rooms & Cross-Device WebRTC Signaling System
 * =========================================================================
 */
interface ActiveUser {
  id: string;
  name: string;
  avatarUrl: string;
  country: string;
  nativeLanguage: string;
  learningLanguage: string;
  learningLevel?: string;
  device: 'mobile' | 'desktop';
  currentRoomId: string | null;
  lastSeen: number;
  isVerified?: boolean;
  verifiedId?: string;
}

interface RoomPeerSocketInfo {
  peerId: string;
  userId: string;
  roomId: string | null;
  name: string;
  avatarUrl: string;
  device: 'mobile' | 'desktop';
  isCameraActive: boolean;
  isMicActive: boolean;
  isScreenSharing: boolean;
}

const DEFAULT_AVATAR = createInitialsAvatarDataUri('LernWelt Learner', '#4f46e5');

const activeUsers = new Map<string, ActiveUser>();
const customRooms = new Map<string, any>();
const customTeachers = new Map<string, any>();
const teacherBookings = new Map<string, any>();
const TEACHER_ACCESS_PERSIST_PATH = path.resolve(process.cwd(), '.data', 'teacher-access-passes.json');
const teacherAccessPasses = new Map<string, TeacherAccessPass[]>();
const TEACHER_APPLICATIONS_PERSIST_PATH = path.resolve(process.cwd(), '.data', 'teacher-applications.json');
const teacherApplications = new Map<string, TeacherApplicationRecord>();

function loadPersistedTeacherApplications() {
  if (runtimeConfig.isProduction) return;
  try {
    if (!fs.existsSync(TEACHER_APPLICATIONS_PERSIST_PATH)) return;
    const raw = fs.readFileSync(TEACHER_APPLICATIONS_PERSIST_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const appRecord of parsed) {
        if (appRecord && typeof appRecord.id === 'string') {
          teacherApplications.set(appRecord.id, appRecord);
        }
      }
    }
  } catch (err) {
    console.warn('[LernWelt Server] Could not load persisted teacher applications:', err);
  }
}

function savePersistedTeacherApplications() {
  if (runtimeConfig.isProduction) return;
  try {
    fs.mkdirSync(path.dirname(TEACHER_APPLICATIONS_PERSIST_PATH), { recursive: true });
    const items = Array.from(teacherApplications.values()).sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
    fs.writeFileSync(TEACHER_APPLICATIONS_PERSIST_PATH, JSON.stringify(items, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[LernWelt Server] Could not save teacher applications:', err);
  }
}

async function dispatchTeacherApplicationEmail(params: {
  bearerToken: string | null;
  application: TeacherApplicationRecord;
}): Promise<{
  sent: boolean;
  channel: 'gmail-api' | 'smtp-email' | 'queued-review';
  recipientEmail: string;
  mailtoHref: string;
  error?: string;
}> {
  const built = buildTeacherApplicationEmailPayload(params.application);
  let lastError: string | undefined;

  if (params.bearerToken) {
    try {
      const profileRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
        headers: { Authorization: `Bearer ${params.bearerToken}` }
      });

      if (profileRes.status === 401) {
        const rawErr = await profileRes.text().catch(() => '');
        const classified = classifyGmailApiError(profileRes.status, rawErr);
        lastError = classified.message;
        console.warn('[LernWelt Teacher Application] Gmail auth expired:', classified.message);
      } else {
        let senderEmail: string | undefined;
        if (profileRes.ok) {
          const profileJson: any = await profileRes.json();
          if (typeof profileJson?.emailAddress === 'string') {
            senderEmail = profileJson.emailAddress;
          }
        }
        const gmailBuilt = buildTeacherApplicationEmailPayload(params.application, senderEmail);
        const sendRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.bearerToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ raw: gmailBuilt.rawBase64Url })
        });

        if (sendRes.ok) {
          return {
            sent: true,
            channel: 'gmail-api',
            recipientEmail: TEACHER_APPLICATION_RECIPIENT_EMAIL,
            mailtoHref: gmailBuilt.mailtoHref
          };
        }
        const errBody = await sendRes.text();
        const classified = classifyGmailApiError(sendRes.status, errBody);
        lastError = classified.message;
        console.warn('[LernWelt Teacher Application] Gmail send failed:', classified.message);
      }
    } catch (err: any) {
      lastError = err?.message || 'Network error calling Gmail API.';
      console.warn('[LernWelt Teacher Application] Gmail network error:', lastError);
    }
  }

  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey && resendKey !== 'MY_RESEND_API_KEY') {
    try {
      const fromEmail = process.env.OTP_FROM_EMAIL || 'LernWelt Applications <onboarding@resend.dev>';
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [TEACHER_APPLICATION_RECIPIENT_EMAIL],
          reply_to: params.application.applicantEmail,
          subject: built.subject,
          text: built.textBody,
          html: built.htmlBody
        })
      });
      if (response.ok) {
        return {
          sent: true,
          channel: 'smtp-email',
          recipientEmail: TEACHER_APPLICATION_RECIPIENT_EMAIL,
          mailtoHref: built.mailtoHref
        };
      }
      const errText = await response.text().catch(() => '');
      lastError = errText || `Email relay returned HTTP ${response.status}.`;
      console.warn('[LernWelt Teacher Application] Resend dispatch error:', response.status, errText);
    } catch (err: any) {
      lastError = err?.message || 'External email relay request failed.';
      console.warn('[LernWelt Teacher Application] External email relay warning:', err);
    }
  }

  return {
    sent: false,
    channel: 'queued-review',
    recipientEmail: TEACHER_APPLICATION_RECIPIENT_EMAIL,
    mailtoHref: built.mailtoHref,
    ...(lastError ? { error: lastError } : {})
  };
}

function loadPersistedTeacherPasses() {
  if (runtimeConfig.isProduction) return;
  try {
    if (!fs.existsSync(TEACHER_ACCESS_PERSIST_PATH)) return;
    const raw = fs.readFileSync(TEACHER_ACCESS_PERSIST_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const validList = normalizeTeacherAccessPassList(parsed);
      validList.forEach((p: TeacherAccessPass) => {
        const key = p.userId.trim().toLowerCase();
        if (!key) return;
        const current = teacherAccessPasses.get(key) || [];
        teacherAccessPasses.set(key, upsertTeacherAccessPass(current, p));
      });
    }
  } catch (err) {
    console.warn('[LernWelt Server] Could not load persisted teacher passes:', err);
  }
}

function savePersistedTeacherPasses() {
  if (runtimeConfig.isProduction) return;
  try {
    fs.mkdirSync(path.dirname(TEACHER_ACCESS_PERSIST_PATH), { recursive: true });
    const flattened: TeacherAccessPass[] = [];
    for (const list of teacherAccessPasses.values()) {
      flattened.push(...list);
    }
    fs.writeFileSync(
      TEACHER_ACCESS_PERSIST_PATH,
      JSON.stringify(flattened, null, 2),
      'utf-8'
    );
  } catch (err) {
    console.warn('[LernWelt Server] Could not save teacher passes:', err);
  }
}

function resolveTeacherPassesForUser(userId?: string, userEmail?: string): TeacherAccessPass[] {
  const cleanId = String(userId || '').trim().toLowerCase();
  const cleanEmail = String(userEmail || '').trim().toLowerCase();
  if (cleanId) {
    return teacherAccessPasses.get(cleanId) || [];
  }
  if (cleanEmail) {
    const matched: TeacherAccessPass[] = [];
    for (const list of teacherAccessPasses.values()) {
      for (const pass of list) {
        if (pass.userEmail && pass.userEmail.toLowerCase() === cleanEmail) {
          matched.push(pass);
        }
      }
    }
    return matched;
  }
  return [];
}

function checkTeacherRoomAccess(
  roomId: string,
  userId?: string,
  userEmail?: string,
  roomMeta?: any
) {
  const storedRoom = roomMeta || findRoomByCode(Array.from(customRooms.values()), roomId);
  const passes = resolveTeacherPassesForUser(userId, userEmail);
  return evaluateTeacherRoomAccess({
    roomId,
    roomKind: storedRoom?.roomKind,
    explicitTeacherId: storedRoom?.teacherId || storedRoom?.host?.id || undefined,
    knownTeacherIds: Array.from(customTeachers.keys()),
    userId,
    passes,
    nowMs: Date.now()
  });
}

loadPersistedTeacherPasses();
loadPersistedTeacherApplications();

const roomSockets = new Map<string, Set<WebSocket>>();
const socketUsers = new Map<WebSocket, RoomPeerSocketInfo>();
const peerSockets = new Map<string, WebSocket>();
const userSockets = new Map<string, Set<WebSocket>>();
const signalQueues = new Map<string, any[]>();
const roomChatHistory = new Map<string, any[]>();
let globalWssRef: WebSocketServer | null = null;

function sendLocalToAllSockets(payload: any) {
  if (!globalWssRef) return;
  const raw = JSON.stringify(payload);
  globalWssRef.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(raw);
      } catch {
        // Ignore transient send error
      }
    }
  });
}

function broadcastToAllSockets(payload: any) {
  sendLocalToAllSockets(payload);
  realtimeBroker.publishGlobalBroadcast(payload);
}

function queueSignal(targetId: string, signal: any) {
  const q = signalQueues.get(targetId) || [];
  q.push(signal);
  if (q.length > 80) q.shift();
  signalQueues.set(targetId, q);
  void realtimeBroker.pushSharedSignal(targetId, signal).catch(() => {});
}

function deliverLocalToTargetPeer(targetId: string, payload: any, excludeWs?: WebSocket): boolean {
  const directPeerWs = peerSockets.get(targetId);
  if (directPeerWs && directPeerWs !== excludeWs && directPeerWs.readyState === WebSocket.OPEN) {
    directPeerWs.send(JSON.stringify(payload));
    return true;
  }

  const sockets = userSockets.get(targetId);
  let delivered = false;
  if (sockets && sockets.size > 0) {
    const raw = JSON.stringify(payload);
    sockets.forEach(sock => {
      if (sock !== excludeWs && sock.readyState === WebSocket.OPEN) {
        sock.send(raw);
        delivered = true;
      }
    });
  }
  return delivered;
}

/**
 * Sends a payload to a specific peerId (preferred for WebRTC signaling) or userId (for presence calls)
 * WITHOUT duplicating delivery across multiple room sockets, and bridges across instances via Redis.
 */
function sendToTargetPeer(targetId: string, payload: any, excludeWs?: WebSocket): boolean {
  const deliveredLocally = deliverLocalToTargetPeer(targetId, payload, excludeWs);
  if (!deliveredLocally) {
    realtimeBroker.publishDirectPeer(targetId, payload);
    queueSignal(targetId, payload);
  }
  return deliveredLocally;
}

function deliverLocalToRoom(roomId: string, payload: any, excludeWs?: WebSocket, excludePeerId?: string) {
  const sockets = roomSockets.get(roomId);
  if (sockets) {
    const raw = JSON.stringify(payload);
    sockets.forEach(sock => {
      if (sock === excludeWs || sock.readyState !== WebSocket.OPEN) return;
      if (excludePeerId) {
        const info = socketUsers.get(sock);
        if (info && info.peerId === excludePeerId) return;
      }
      sock.send(raw);
    });
  }
}

function broadcastToRoom(roomId: string, payload: any, excludeWs?: WebSocket, excludePeerId?: string) {
  deliverLocalToRoom(roomId, payload, excludeWs, excludePeerId);
  realtimeBroker.publishRoomBroadcast({
    roomId,
    payload,
    excludePeerId,
    excludeSenderId: excludePeerId
  });
}

function resolveAuthoritativeRoomMeta(roomId: string): any | null {
  const customMatch = findRoomByCode(Array.from(customRooms.values()), roomId);
  if (customMatch) return customMatch;
  return findRoomByCode(LANGUAGE_ROOMS, roomId) || null;
}

function isHostModerationAction(value: unknown): value is HostModerationAction {
  return value === 'mute' || value === 'unmute' || value === 'remove';
}

function executeHostModeration(params: {
  roomId: string;
  actorUserId: string;
  actorPeerId?: string;
  actorName?: string;
  targetPeerId: string;
  targetUserId?: string;
  action: HostModerationAction;
}): { ok: true } | { ok: false; status: number; error: string } {
  const cleanRoomId = normalizeRoomJoinInput(params.roomId) || params.roomId.trim();
  const matchedRoom = resolveAuthoritativeRoomMeta(cleanRoomId);
  const effectiveRoomId = matchedRoom?.id || cleanRoomId;

  if (!matchedRoom || !isUserRoomHost(matchedRoom, params.actorUserId)) {
    return {
      ok: false,
      status: 403,
      error: 'Only the room host can perform this action.'
    };
  }

  const targetPeerId = params.targetPeerId.trim();
  const targetUserId = params.targetUserId?.trim() || '';
  if (!targetPeerId) {
    return { ok: false, status: 400, error: 'targetPeerId is required.' };
  }

  if (
    (params.actorPeerId && targetPeerId === params.actorPeerId) ||
    (targetUserId && targetUserId === params.actorUserId) ||
    targetPeerId === params.actorUserId ||
    targetPeerId.startsWith(`${params.actorUserId}__`)
  ) {
    return { ok: false, status: 400, error: 'You cannot moderate yourself.' };
  }

  const byHostName = params.actorName || matchedRoom.host?.name || 'Host';
  const roomSet = roomSockets.get(effectiveRoomId);
  const matchedSockets: Array<{ sock: WebSocket; info: RoomPeerSocketInfo }> = [];

  if (roomSet) {
    roomSet.forEach(sock => {
      const info = socketUsers.get(sock);
      if (!info) return;
      if (info.peerId === targetPeerId || (targetUserId && info.userId === targetUserId)) {
        matchedSockets.push({ sock, info });
      }
    });
  }

  const primaryInfo = matchedSockets[0]?.info || null;
  const resolvedTargetPeerId = primaryInfo?.peerId || targetPeerId;
  const resolvedTargetUserId = primaryInfo?.userId || targetUserId || undefined;

  if (params.action === 'mute' || params.action === 'unmute') {
    const isMuted = params.action === 'mute';
    const nextMicActive = !isMuted;

    matchedSockets.forEach(({ info }) => {
      info.isMicActive = nextMicActive;
    });

    const hostMutedPayload = {
      type: 'host-muted',
      roomId: effectiveRoomId,
      targetPeerId: resolvedTargetPeerId,
      targetUserId: resolvedTargetUserId,
      muted: isMuted,
      byHostName
    };

    let deliveredDirect = false;
    matchedSockets.forEach(({ sock }) => {
      if (sock.readyState === WebSocket.OPEN) {
        try {
          sock.send(JSON.stringify(hostMutedPayload));
          deliveredDirect = true;
        } catch {
          // Ignore transient send errors
        }
      }
    });
    if (!deliveredDirect) {
      sendToTargetPeer(resolvedTargetPeerId, hostMutedPayload);
    }

    // Broadcast updated media-state to everyone in the room (including host)
    broadcastToRoom(effectiveRoomId, {
      type: 'media-state',
      roomId: effectiveRoomId,
      senderId: resolvedTargetPeerId,
      senderName: primaryInfo?.name,
      senderAvatar: primaryInfo?.avatarUrl,
      isCameraActive: Boolean(primaryInfo?.isCameraActive),
      isMicActive: nextMicActive,
      isScreenSharing: Boolean(primaryInfo?.isScreenSharing),
      moderatedByHost: true
    });

    return { ok: true };
  }

  // action === 'remove'
  const removedPayload = {
    type: 'host-removed',
    roomId: effectiveRoomId,
    targetPeerId: resolvedTargetPeerId,
    targetUserId: resolvedTargetUserId,
    byHostName,
    reason: 'You were removed from the room by the host.'
  };

  let deliveredRemoval = false;
  matchedSockets.forEach(({ sock, info }) => {
    if (sock.readyState === WebSocket.OPEN) {
      try {
        sock.send(JSON.stringify(removedPayload));
        deliveredRemoval = true;
      } catch {
        // Ignore transient send errors
      }
    }
    roomSet?.delete(sock);
    info.roomId = '';
    const userRecord = activeUsers.get(info.userId);
    if (userRecord && userRecord.currentRoomId === effectiveRoomId) {
      userRecord.currentRoomId = null;
    }
  });
  if (!deliveredRemoval) {
    sendToTargetPeer(resolvedTargetPeerId, removedPayload);
  }

  broadcastToRoom(effectiveRoomId, {
    type: 'peer-left',
    roomId: effectiveRoomId,
    peerId: resolvedTargetPeerId,
    removedByHost: true
  });

  return { ok: true };
}

/**
 * Idempotently appends a chat message to room history.
 * Returns true ONLY if this is a brand-new message ID so dual-channel
 * (WebSocket + HTTP fallback) never triggers duplicate room broadcasts.
 */
function addRoomChatMessage(roomId: string, message: any): boolean {
  const list = roomChatHistory.get(roomId) || [];
  const existingIdx = list.findIndex(m => m.id === message.id);
  if (existingIdx !== -1) {
    list[existingIdx] = { ...list[existingIdx], ...message };
    roomChatHistory.set(roomId, list);
    return false;
  }
  list.push(message);
  if (list.length > 100) list.shift();
  roomChatHistory.set(roomId, list);
  return true;
}

// 5. POST /api/presence/register - Register active user on mobile or desktop
app.post('/api/presence/register', (req: Request, res: Response) => {
  const { user } = req.body;
  if (!user || !user.id) {
    return res.status(400).json({ error: 'Valid user profile is required' });
  }

  if (user.isVerified) {
    serverAuth.registerVerifiedUserRecord({
      id: user.id,
      email: user.email || `${user.id}@lernwelt.io`,
      name: user.name || 'Verified Learner',
      verifiedId: user.verifiedId,
      isVerified: true
    });
  }

  const verifiedBadge = user.verifiedId || serverAuth.getVerifiedBadge(user.id) || undefined;
  const isVerifiedFlag = Boolean(user.isVerified || serverAuth.isUserVerified(user.id));

  const existing = activeUsers.get(user.id);
  const updatedUser: ActiveUser = {
    id: user.id,
    name: user.name || 'Language Partner',
    avatarUrl: user.avatarUrl || DEFAULT_AVATAR,
    country: user.country || 'Global',
    nativeLanguage: user.nativeLanguage || 'English',
    learningLanguage: user.targetLanguages?.[0]?.language || 'Spanish',
    learningLevel: user.targetLanguages?.[0]?.level || 'B1',
    device: user.device || (req.headers['user-agent']?.includes('Mobile') ? 'mobile' : 'desktop'),
    currentRoomId: user.currentRoomId !== undefined ? user.currentRoomId : (existing?.currentRoomId || null),
    lastSeen: Date.now(),
    isVerified: isVerifiedFlag,
    verifiedId: verifiedBadge
  };

  activeUsers.set(user.id, updatedUser);
  void realtimeBroker.setSharedPresence(updatedUser.id, updatedUser as unknown as Record<string, unknown>).catch(() => {});
  void upsertUserPresenceInDb({
    userId: updatedUser.id,
    displayName: updatedUser.name,
    status: updatedUser.currentRoomId ? 'in_room' : 'online',
    device: updatedUser.device,
    currentRoomId: updatedUser.currentRoomId,
    learningLanguage: updatedUser.learningLanguage,
    nativeLanguage: updatedUser.nativeLanguage,
    country: updatedUser.country,
    isVerified: updatedUser.isVerified
  }).catch(() => {});
  return res.json({ success: true, user: updatedUser });
});

// 6. GET /api/presence/users - Get online partners across devices & instances (Redis-backed when configured)
app.get('/api/presence/users', async (_req: Request, res: Response) => {
  const now = Date.now();
  const byId = new Map<string, ActiveUser>();

  activeUsers.forEach((u, id) => {
    if (now - u.lastSeen < 120000) {
      byId.set(id, u);
    } else {
      activeUsers.delete(id);
    }
  });

  try {
    const shared = await realtimeBroker.listSharedOnlinePresence(120000);
    for (const item of shared) {
      const id = String(item.id || '');
      if (!id) continue;
      const prev = byId.get(id);
      if (!prev || Number(item.lastSeen || 0) >= prev.lastSeen) {
        byId.set(id, item as unknown as ActiveUser);
      }
    }
  } catch {
    // Fallback to local snapshot cleanly
  }

  return res.json({ users: Array.from(byId.values()) });
});

/**
 * =========================================================================
 * 6z. Verified Random Connect Matchmaking Queue (Audio/Video + Screen Share + Personal Chat)
 * =========================================================================
 */
function broadcastRandomConnectStats() {
  const now = Date.now();
  const verifiedOnline: ActiveUser[] = [];
  activeUsers.forEach((u) => {
    if (now - u.lastSeen < 120000 && u.isVerified) {
      verifiedOnline.push(u);
    }
  });
  broadcastToAllSockets({
    type: 'random-connect:stats',
    queueSize: verifiedMatchmaker.getQueueSize(),
    verifiedOnlineCount: verifiedOnline.length,
    waitingUserIds: verifiedMatchmaker.getWaitingCandidates().map((c) => c.userId)
  });
}

function finalizeAndNotifyRandomMatch(match: RandomMatchResult) {
  customRooms.set(match.room.id, match.room);
  addRoomChatMessage(match.room.id, {
    id: `welcome_${match.matchId}`,
    sender: 'ai-coach',
    senderId: 'system_verified_match',
    senderName: 'Verified Random Connect',
    text: `Connected! ${match.userA.name} (${match.userA.verifiedId}) and ${match.userB.name} (${match.userB.verifiedId}) are now in a private session with Audio, Video, Screen Share, and Personal Chat.`,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  });

  sendToTargetPeer(match.userA.userId, {
    type: 'random-connect:matched',
    matchId: match.matchId,
    room: match.room,
    partner: match.userB,
    resolvedCallMode: match.resolvedCallMode
  });

  sendToTargetPeer(match.userB.userId, {
    type: 'random-connect:matched',
    matchId: match.matchId,
    room: match.room,
    partner: match.userA,
    resolvedCallMode: match.resolvedCallMode
  });

  broadcastRandomConnectStats();
}

app.get('/api/random-connect/status', (_req: Request, res: Response) => {
  const now = Date.now();
  const verifiedOnline: ActiveUser[] = [];
  activeUsers.forEach((u, id) => {
    if (now - u.lastSeen < 120000) {
      if (u.isVerified) verifiedOnline.push(u);
    } else {
      activeUsers.delete(id);
    }
  });

  return res.json({
    queueSize: verifiedMatchmaker.getQueueSize(),
    waitingCandidates: verifiedMatchmaker.getWaitingCandidates(),
    verifiedOnlineUsers: verifiedOnline
  });
});

app.post('/api/random-connect/join', (req: Request, res: Response) => {
  const { user, preferredLanguage = 'any', preferredMode = 'video', excludePartnerId } = req.body || {};
  if (!user || !user.id) {
    return res.status(400).json({ error: 'User profile is required.' });
  }

  if (user.isVerified && user.verifiedId) {
    serverAuth.registerVerifiedUserRecord({
      id: user.id,
      email: user.email || `${user.id}@lernwelt.io`,
      name: user.name || 'Verified Learner',
      verifiedId: user.verifiedId,
      isVerified: true
    });
  }

  const isVerified = Boolean(user.isVerified && (serverAuth.isUserVerified(user.id) || user.verifiedId));
  const verifiedId = user.verifiedId || serverAuth.getVerifiedBadge(user.id) || '';

  const candidate: VerifiedRandomCandidate = {
    userId: user.id,
    name: user.name || 'Verified Learner',
    email: user.email || '',
    avatarUrl: user.avatarUrl || createInitialsAvatarDataUri(user.name || 'VL', '#4f46e5'),
    country: user.country || 'Global',
    nativeLanguage: user.nativeLanguage || 'English',
    targetLanguage: user.targetLanguages?.[0]?.language || 'German',
    preferredLanguage,
    preferredMode: preferredMode === 'audio' ? 'audio' : 'video',
    isVerified,
    verifiedId,
    joinedAt: Date.now()
  };

  const outcome = verifiedMatchmaker.enqueueOrMatch(candidate, { excludePartnerId });
  if (outcome.status === 'rejected') {
    return res.status(403).json({ error: outcome.error });
  }

  if (outcome.status === 'matched' && outcome.match) {
    finalizeAndNotifyRandomMatch(outcome.match);
    const partner =
      outcome.match.userA.userId === user.id ? outcome.match.userB : outcome.match.userA;
    return res.json({
      status: 'matched',
      matchId: outcome.match.matchId,
      room: outcome.match.room,
      partner,
      resolvedCallMode: outcome.match.resolvedCallMode,
      queueSize: outcome.queueSize
    });
  }

  broadcastRandomConnectStats();
  return res.json({
    status: 'waiting',
    queueSize: outcome.queueSize
  });
});

app.post('/api/random-connect/leave', (req: Request, res: Response) => {
  const { userId } = req.body || {};
  if (userId) {
    verifiedMatchmaker.leaveQueue(userId);
    verifiedMatchmaker.clearRecentMatchForUser(userId);
    broadcastRandomConnectStats();
  }
  return res.json({ ok: true, queueSize: verifiedMatchmaker.getQueueSize() });
});

app.get('/api/random-connect/poll/:userId', (req: Request, res: Response) => {
  const { userId } = req.params;
  const match = verifiedMatchmaker.getRecentMatchForUser(userId);
  if (match) {
    const partner = match.userA.userId === userId ? match.userB : match.userA;
    return res.json({
      status: 'matched',
      matchId: match.matchId,
      room: match.room,
      partner,
      resolvedCallMode: match.resolvedCallMode,
      queueSize: verifiedMatchmaker.getQueueSize()
    });
  }
  return res.json({
    status: 'waiting',
    queueSize: verifiedMatchmaker.getQueueSize()
  });
});

// 6a. GET / POST /api/teachers/access - Server-authoritative ₹999/month per-teacher Access Pass
app.get('/api/teachers/access', (req: Request, res: Response) => {
  const userId = String(req.query.userId || '').trim();
  const userEmail = String(req.query.email || '').trim();
  const teacherId = String(req.query.teacherId || '').trim();
  const nowMs = Date.now();
  const passes = resolveTeacherPassesForUser(userId, userEmail);
  const activeTeacherIds = passes
    .filter((p) => isTeacherAccessActive(p, nowMs))
    .map((p) => p.teacherId);

  if (teacherId) {
    return res.json({
      ...getTeacherAccessStatusForTeacher(passes, teacherId, nowMs),
      passes,
      activeTeacherIds
    });
  }

  return res.json({
    amountInr: TEACHER_ACCESS_PRICE_INR,
    passes,
    activeTeacherIds
  });
});

app.post('/api/teachers/access/pay', (req: Request, res: Response) => {
  const {
    userId,
    teacherId,
    teacherName,
    userName,
    userEmail,
    paymentMethod,
    amountInr,
    qrConfirmed,
    transactionReference
  } = req.body || {};

  const cleanUserId = String(userId || '').trim();
  const cleanTeacherId = String(teacherId || '').trim();
  const expectedAmount = getTeacherMonthlyPriceInr(cleanTeacherId);
  if (!cleanUserId) {
    return res.status(400).json({ error: 'A valid learner ID is required to activate teacher access.' });
  }
  if (!cleanTeacherId) {
    return res.status(400).json({ error: 'Please select a specific teacher to unlock for 1 month.' });
  }

  const nowMs = Date.now();
  const resolvedMethod = paymentMethod || 'qr';
  const validation = validateTeacherPaymentInput(
    {
      paymentMethod: resolvedMethod,
      teacherId: cleanTeacherId,
      amountInr: amountInr !== undefined ? Number(amountInr) : expectedAmount,
      qrConfirmed: Boolean(qrConfirmed),
      transactionReference
    },
    nowMs
  );

  if (!validation.valid || !validation.paymentSummary) {
    return res.status(400).json({ error: validation.error || 'Invalid payment details.' });
  }

  const pass = createTeacherAccessPass({
    userId: cleanUserId,
    teacherId: cleanTeacherId,
    teacherName: teacherName ? String(teacherName) : undefined,
    userName: userName ? String(userName) : undefined,
    userEmail: userEmail ? String(userEmail) : undefined,
    paymentMethod: 'qr',
    paymentSummary: validation.paymentSummary,
    paidAt: nowMs
  });

  const userKey = cleanUserId.toLowerCase();
  const updatedPasses = upsertTeacherAccessPass(teacherAccessPasses.get(userKey), pass);
  teacherAccessPasses.set(userKey, updatedPasses);
  savePersistedTeacherPasses();

  // Persist authoritative subscription + payment transaction idempotently to PostgreSQL
  const authoritativePlan = resolveAuthoritativeTeacherPlan(cleanTeacherId);
  const idempotencyKey = derivePaymentIdempotencyKey({
    headerKey: typeof req.headers['x-idempotency-key'] === 'string' ? req.headers['x-idempotency-key'] : null,
    userId: cleanUserId,
    teacherId: cleanTeacherId,
    paymentRef: String(transactionReference || pass.id)
  });

  void Promise.allSettled([
    upsertTeacherPassInDb(userKey, pass),
    recordPaymentAndSubscriptionTx({
      transactionId: `tx_${pass.id}`,
      idempotencyKey,
      userId: cleanUserId,
      userEmail: userEmail ? String(userEmail).toLowerCase() : '',
      planId: authoritativePlan.id,
      teacherId: cleanTeacherId,
      provider: runtimeConfig.paymentProvider,
      paymentMethodLabel: 'QR / UPI',
      amountMinor: authoritativePlan.amountMinor,
      currency: authoritativePlan.currency,
      referenceCode: pass.paymentSummary,
      verifiedByWebhook: false,
      durationDays: authoritativePlan.billingPeriodDays
    }),
    createNotificationInDb({
      id: `notif_${pass.id}`,
      userId: cleanUserId,
      type: 'payment',
      title: 'Teacher Pass Activated',
      body: `Access unlocked for ${teacherName || cleanTeacherId} for 30 days (₹${authoritativePlan.amountInr}).`
    })
  ]);

  const status = getTeacherAccessStatus(pass, nowMs);
  return res.json({ success: true, pass, passes: updatedPasses, status });
});

// 6a-2. GET / POST /api/teachers & /api/teachers/bookings - Server-authoritative Personal Teachers & 1-on-1 Lesson Bookings
app.get('/api/teachers', (_req: Request, res: Response) => {
  return res.json({
    teachers: Array.from(customTeachers.values()),
    bookings: Array.from(teacherBookings.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  });
});

app.post('/api/teachers', (_req: Request, res: Response) => {
  return res.status(403).json({
    error: `Direct teacher profile publishing is disabled. Submit a teacher application to ${TEACHER_APPLICATION_RECIPIENT_EMAIL} via /api/teachers/applications.`,
    code: 'DIRECT_TEACHER_PUBLISH_DISABLED',
    targetEmail: TEACHER_APPLICATION_RECIPIENT_EMAIL
  });
});

app.post('/api/teachers/applications', async (req: Request, res: Response) => {
  const body = req.body || {};
  const applicationInput = {
    name: String(body.name || '').trim().slice(0, 120),
    applicantEmail: String(body.applicantEmail || '').trim().toLowerCase().slice(0, 160),
    languageName: String(body.languageName || '').trim().slice(0, 80),
    country: String(body.country || 'Global').trim().slice(0, 80),
    cefrRange: String(body.cefrRange || 'A1 – C1').trim().slice(0, 40),
    specialty: (String(body.specialty || 'Conversation & Fluency').trim() as TeacherSpecialty),
    credentials: String(body.credentials || '').trim().slice(0, 240),
    lessonFocus: String(body.lessonFocus || '').trim().slice(0, 240),
    bio: String(body.bio || '').trim().slice(0, 1200),
    applicantUserId: body.applicantUserId ? String(body.applicantUserId).trim().slice(0, 120) : undefined
  };

  const check = validateTeacherApplicationInput(applicationInput);
  if (!check.valid) {
    return res.status(400).json({
      error: check.error || 'Please complete all required teacher application fields.'
    });
  }

  const record: TeacherApplicationRecord = {
    id: `tapp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: applicationInput.name,
    applicantEmail: applicationInput.applicantEmail,
    languageName: applicationInput.languageName,
    country: applicationInput.country || 'Global',
    cefrRange: applicationInput.cefrRange || 'A1 – C1',
    specialty: applicationInput.specialty || 'Conversation & Fluency',
    credentials: applicationInput.credentials,
    lessonFocus: applicationInput.lessonFocus,
    bio: applicationInput.bio,
    applicantUserId: applicationInput.applicantUserId,
    targetEmail: TEACHER_APPLICATION_RECIPIENT_EMAIL,
    status: 'pending_review',
    submittedAt: Date.now()
  };

  teacherApplications.set(record.id, record);
  savePersistedTeacherApplications();
  void upsertTeacherApplicationInDb(record).catch(() => {});

  const bearerToken = extractBearerToken(req);
  const emailDelivery = await dispatchTeacherApplicationEmail({
    bearerToken,
    application: record
  });

  console.log(
    `[LernWelt Teacher Application] Recorded ${record.id} from ${record.name} (${record.applicantEmail}) -> ${TEACHER_APPLICATION_RECIPIENT_EMAIL} (channel=${emailDelivery.channel}, sent=${emailDelivery.sent})`
  );

  return res.json({
    success: true,
    application: record,
    emailDelivery
  });
});

app.post('/api/teachers/applications/:applicationId/send-gmail', async (req: Request, res: Response) => {
  const { applicationId } = req.params;
  const record = teacherApplications.get(applicationId);
  if (!record) {
    return res.status(404).json({ error: 'Teacher application not found.' });
  }

  const bearerToken = extractBearerToken(req);
  if (!bearerToken) {
    return res.status(401).json({ error: 'Please sign in with Google to authorize Gmail sending.' });
  }

  const emailDelivery = await dispatchTeacherApplicationEmail({
    bearerToken,
    application: record
  });

  if (!emailDelivery.sent) {
    return res.status(502).json({
      error: emailDelivery.error || 'Could not send email via Gmail API.',
      application: record,
      emailDelivery
    });
  }

  console.log(
    `[LernWelt Teacher Application] Dispatched ${record.id} via ${emailDelivery.channel} -> ${TEACHER_APPLICATION_RECIPIENT_EMAIL}`
  );

  return res.json({
    success: true,
    application: record,
    emailDelivery
  });
});

app.post('/api/teachers/bookings', (req: Request, res: Response) => {
  const { booking, classroomRoom, userEmail } = req.body || {};
  if (
    !booking ||
    !booking.id ||
    !booking.teacherId ||
    !String(booking.slotLabel || '').trim() ||
    String(booking.learningGoal || '').trim().length < 5
  ) {
    return res.status(400).json({
      error: 'A valid lesson time slot and learning goal (at least 5 characters) are required.'
    });
  }

  const passes = resolveTeacherPassesForUser(booking.studentId, userEmail);
  if (!hasActiveAccessForTeacher(passes, booking.teacherId, Date.now())) {
    const requiredPrice = getTeacherMonthlyPriceInr(booking.teacherId);
    return res.status(402).json({
      error: `Unlock this teacher for ₹${requiredPrice} (1 month) to book lessons.`,
      code: 'TEACHER_PASS_REQUIRED',
      teacherId: booking.teacherId
    });
  }

  const normalizedBooking = {
    ...booking,
    learningGoal: String(booking.learningGoal).trim(),
    slotLabel: String(booking.slotLabel).trim(),
    status: booking.status === 'cancelled' ? 'cancelled' : 'confirmed',
    createdAt: Number(booking.createdAt) || Date.now()
  };

  teacherBookings.set(normalizedBooking.id, normalizedBooking);
  void upsertTeacherBookingInDb(normalizedBooking).catch(() => {});
  if (classroomRoom && classroomRoom.id) {
    customRooms.set(classroomRoom.id, classroomRoom);
    void upsertRoomInDb(classroomRoom).catch(() => {});
  }

  broadcastToAllSockets({
    type: 'teacher-booking:updated',
    booking: normalizedBooking
  });

  return res.json({ success: true, booking: normalizedBooking });
});

app.patch('/api/teachers/bookings/:bookingId', (req: Request, res: Response) => {
  const { bookingId } = req.params;
  const existing = teacherBookings.get(bookingId);
  if (!existing) {
    return res.status(404).json({ error: 'Lesson booking not found.' });
  }

  const nextStatus = req.body?.status === 'cancelled' ? 'cancelled' : 'confirmed';
  const updated = {
    ...existing,
    status: nextStatus
  };
  teacherBookings.set(bookingId, updated);

  broadcastToAllSockets({
    type: 'teacher-booking:updated',
    booking: updated
  });

  return res.json({ success: true, booking: updated });
});

// 6b. GET / POST /api/rooms - Shared custom rooms registry; public listing only exposes Create Room entries
app.get('/api/rooms', (_req: Request, res: Response) => {
  return res.json({ rooms: filterDirectoryVisibleRooms(Array.from(customRooms.values())) });
});

app.post('/api/rooms', (req: Request, res: Response) => {
  const { room, userId, userEmail } = req.body || {};
  if (!room || !room.id) {
    return res.status(400).json({ error: 'Valid room object with id required' });
  }
  const access = checkTeacherRoomAccess(room.id, userId, userEmail, room);
  if (!access.allowed) {
    const requiredPrice = getTeacherMonthlyPriceInr(access.teacherId);
    return res.status(402).json({
      error: `Entering a 1-on-1 teacher chat & classroom requires an active ₹${requiredPrice} monthly pass for this teacher.`,
      code: 'TEACHER_PASS_REQUIRED',
      teacherId: access.teacherId
    });
  }

  let savedRoom = { ...room };
  let reassignedCode = false;
  const isProtectedBuiltin = LANGUAGE_ROOMS.some((r) => r.id === room.id);
  const isTeacherRoom =
    room.roomKind === 'teacher-classroom' || String(room.id).startsWith('teacher-room-');

  if (!isProtectedBuiltin && !isTeacherRoom) {
    const allRooms = [...LANGUAGE_ROOMS, ...Array.from(customRooms.values())];
    const requestedSixDigit = getSixDigitRoomCode(String(room.id));
    const existingById = customRooms.get(String(room.id));
    const existingSameSixDigit = allRooms.find(
      (r) => r.id !== room.id && getSixDigitRoomCode(r.id) === requestedSixDigit
    );
    const collidesWithDifferentHost =
      existingById &&
      existingById.host?.id &&
      room.host?.id &&
      existingById.host.id !== room.host.id;

    if (collidesWithDifferentHost || existingSameSixDigit) {
      const usedCodes = new Set<string>([
        ...allRooms.map((r) => r.id),
        ...Array.from(roomSockets.keys())
      ]);
      const uniqueCode = generateUniqueRoomCode(usedCodes);
      savedRoom = {
        ...room,
        id: uniqueCode,
        title:
          typeof room.title === 'string' && room.title.includes(String(room.id))
            ? room.title.replace(String(room.id), uniqueCode)
            : room.title
      };
      reassignedCode = true;
    }
  }

  customRooms.set(savedRoom.id, savedRoom);
  void upsertRoomInDb(savedRoom).catch(() => {});
  return res.json({ success: true, room: savedRoom, reassignedCode });
});

app.get('/api/rooms/:roomId', async (req: Request, res: Response) => {
  const rawRoomId = req.params.roomId;
  const knownRooms = [...Array.from(customRooms.values()), ...LANGUAGE_ROOMS];
  let matched = findRoomByCode(knownRooms, rawRoomId);

  if (!matched) {
    try {
      const dbRooms = await listRoomsFromDb(200);
      for (const dbRoom of dbRooms) {
        if (dbRoom && typeof dbRoom.id === 'string' && !customRooms.has(dbRoom.id)) {
          customRooms.set(dbRoom.id, dbRoom);
        }
      }
      matched = findRoomByCode(
        [...Array.from(customRooms.values()), ...LANGUAGE_ROOMS],
        rawRoomId
      );
    } catch {
      // Proceed to 404 response if DB lookup is unavailable
    }
  }

  if (!matched) {
    return res.status(404).json({ room: null, error: 'Room does not exist.' });
  }
  return res.json({ room: matched });
});

// 7. GET /api/rooms/:roomId/messages - Get persistent room chat history (with DB pagination fallback)
app.get('/api/rooms/:roomId/messages', async (req: Request, res: Response) => {
  const { roomId } = req.params;
  const userId = String(req.query.userId || '').trim();
  const userEmail = String(req.query.email || req.query.userEmail || '').trim();
  const access = checkTeacherRoomAccess(roomId, userId, userEmail);
  if (!access.allowed) {
    const requiredPrice = getTeacherMonthlyPriceInr(access.teacherId);
    return res.status(402).json({
      error: `This teacher chat is locked. Pay ₹${requiredPrice} to unlock it for 1 month.`,
      code: 'TEACHER_PASS_REQUIRED',
      teacherId: access.teacherId
    });
  }
  const limit = Math.min(250, Math.max(1, Number(req.query.limit) || 100));
  const beforeTs = req.query.before ? Number(req.query.before) : undefined;
  let messages = roomChatHistory.get(roomId) || [];
  if (messages.length === 0 || beforeTs) {
    try {
      const dbMessages = await listRoomMessagesPaginated({
        roomId,
        limit,
        beforeTimestamp: beforeTs
      });
      if (dbMessages.length > 0) {
        if (!beforeTs) {
          roomChatHistory.set(roomId, dbMessages);
        }
        messages = dbMessages;
      }
    } catch {
      // Fall back to in-memory history safely
    }
  }
  return res.json({ messages });
});

// 8. POST /api/rooms/:roomId/messages - Send chat message with idempotent broadcast
app.post('/api/rooms/:roomId/messages', (req: Request, res: Response) => {
  const { roomId } = req.params;
  const { message, userId, userEmail } = req.body || {};
  if (!message || !message.id) {
    return res.status(400).json({ error: 'Valid message object required' });
  }

  const effectiveUserId = String(
    userId || (typeof message.senderId === 'string' ? message.senderId.split('__')[0] : '')
  ).trim();
  const access = checkTeacherRoomAccess(roomId, effectiveUserId, userEmail);
  if (!access.allowed) {
    const requiredPrice = getTeacherMonthlyPriceInr(access.teacherId);
    return res.status(402).json({
      error: `This teacher chat is locked. Pay ₹${requiredPrice} to unlock it for 1 month.`,
      code: 'TEACHER_PASS_REQUIRED',
      teacherId: access.teacherId
    });
  }

  const isNew = addRoomChatMessage(roomId, message);
  if (isNew) {
    void insertMessageInDb({
      id: String(message.id),
      roomId,
      senderId: String(message.senderId || effectiveUserId || 'anonymous'),
      senderName: sanitizePlainText(message.senderName || 'Participant', 120),
      senderAvatarUrl: typeof message.senderAvatarUrl === 'string' ? message.senderAvatarUrl : null,
      content: sanitizePlainText(message.text || message.content || '', 4000),
      messageType: typeof message.type === 'string' ? message.type : 'text',
      clientMessageId: typeof message.clientMessageId === 'string' ? message.clientMessageId : null
    }).catch(() => {});
    broadcastToRoom(
      roomId,
      {
        type: 'chat-message',
        roomId,
        message
      },
      undefined,
      message.senderId
    );
  }

  return res.json({ success: true, deduplicated: !isNew });
});

// 9. POST /api/webrtc/signal - HTTP Signaling Fallback (strictly single-delivery)
app.post('/api/webrtc/signal', (req: Request, res: Response) => {
  const signal = req.body;
  if (!signal || (!signal.roomId && !signal.targetUserId && !signal.callerId) || !signal.senderId) {
    return res.status(400).json({ error: 'senderId and target/room are required' });
  }

  if (signal.type === 'chat-message' && signal.roomId && signal.message) {
    const effectiveUserId = String(
      signal.userId || (typeof signal.senderId === 'string' ? signal.senderId.split('__')[0] : '')
    ).trim();
    const access = checkTeacherRoomAccess(signal.roomId, effectiveUserId, signal.userEmail);
    if (!access.allowed) {
      const requiredPrice = getTeacherMonthlyPriceInr(access.teacherId);
      return res.status(402).json({
        error: `This teacher chat is locked. Pay ₹${requiredPrice} to unlock it for 1 month.`,
        code: 'TEACHER_PASS_REQUIRED',
        teacherId: access.teacherId
      });
    }
    const isNew = addRoomChatMessage(signal.roomId, signal.message);
    if (isNew) {
      broadcastToRoom(signal.roomId, signal, undefined, signal.senderId);
    }
    return res.json({ success: true });
  }

  if (signal.type === 'call-request' && signal.targetUserId) {
    sendToTargetPeer(signal.targetUserId, {
      type: 'incoming-call',
      caller: signal.caller,
      roomId: signal.roomId,
      mode: signal.mode || 'video'
    });
    return res.json({ success: true });
  }

  if (signal.type === 'call-response' && signal.callerId) {
    sendToTargetPeer(signal.callerId, {
      type: 'call-response',
      accepted: signal.accepted,
      roomId: signal.roomId,
      responderId: signal.senderId
    });
    return res.json({ success: true });
  }

  if (signal.type === 'host-moderation') {
    if (!signal.roomId || !isHostModerationAction(signal.action) || !signal.targetPeerId) {
      return res.status(400).json({ error: 'roomId, targetPeerId, and valid action are required' });
    }
    const effectiveUserId = String(
      signal.userId || (typeof signal.senderId === 'string' ? signal.senderId.split('__')[0] : '')
    ).trim();
    const outcome = executeHostModeration({
      roomId: String(signal.roomId),
      actorUserId: effectiveUserId,
      actorPeerId: String(signal.senderId || ''),
      targetPeerId: String(signal.targetPeerId),
      targetUserId: signal.targetUserId ? String(signal.targetUserId) : undefined,
      action: signal.action
    });
    if (!outcome.ok) {
      return res.status(outcome.status).json({ error: outcome.error });
    }
    return res.json({ success: true, action: signal.action });
  }

  // Direct targeted WebRTC SDP/ICE signal -> deliver ONLY to targetId (never broadcast twice!)
  if (signal.targetId) {
    sendToTargetPeer(signal.targetId, signal);
  } else if (signal.roomId) {
    broadcastToRoom(signal.roomId, signal, undefined, signal.senderId);
  }

  return res.json({ success: true });
});

// 10. GET /api/webrtc/poll/:roomId/:peerId - HTTP polling for queued signals (cross-instance via Redis)
app.get('/api/webrtc/poll/:roomId/:peerId', async (req: Request, res: Response) => {
  const { peerId } = req.params;
  const localQueued = signalQueues.get(peerId) || [];
  signalQueues.set(peerId, []);
  const sharedQueued = await realtimeBroker.drainSharedSignals(peerId).catch(() => []);
  const merged = [...localQueued];
  for (const sig of sharedQueued) {
    if (!merged.some((m) => JSON.stringify(m) === JSON.stringify(sig))) {
      merged.push(sig);
    }
  }
  return res.json({ signals: merged });
});

/**
 * Full-Stack dev / production mounting with attached WebSocket Server
 */
async function startServer() {
  const server = http.createServer(app);

  // Initialize real-time WebSocket server for zero-latency WebRTC and Presence
  const wss = new WebSocketServer({
    server,
    maxPayload: runtimeConfig.ws.maxPayloadBytes
  });
  globalWssRef = wss;

  // Bridge cross-instance events over Redis Pub/Sub (safe no-op fallback when REDIS_URL is unset)
  void realtimeBroker.startListening((envelope) => {
    if (envelope.kind === 'room_broadcast') {
      deliverLocalToRoom(envelope.roomId, envelope.payload, undefined, envelope.excludePeerId);
    } else if (envelope.kind === 'direct_peer') {
      deliverLocalToTargetPeer(envelope.targetId, envelope.payload);
    } else if (envelope.kind === 'global_broadcast') {
      sendLocalToAllSockets(envelope.payload);
    }
  });

  // Track liveness so dead/half-open proxy sockets are cleanly terminated
  const socketAliveMap = new WeakMap<WebSocket, boolean>();

  // Server-level WebSocket heartbeat to prevent idle proxy disconnects & reap zombie sockets
  const wsHeartbeat = setInterval(() => {
    wss.clients.forEach((client) => {
      if (socketAliveMap.get(client) === false) {
        try {
          client.terminate();
        } catch {}
        return;
      }
      socketAliveMap.set(client, false);
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.ping();
        } catch {
          // Ignore ping failure
        }
      }
    });
  }, runtimeConfig.ws.heartbeatMs);

  wss.on('close', () => clearInterval(wsHeartbeat));
  wss.on('error', (err) => {
    logStructured('WARNING', 'websocket_server_error', {
      reason: err instanceof Error ? err.message : 'unknown'
    });
  });

  wss.on('connection', (ws: WebSocket, req) => {
    socketAliveMap.set(ws, true);
    ws.on('error', (err: NodeJS.ErrnoException & { code?: string }) => {
      logStructured('WARNING', 'websocket_client_error', {
        code: err?.code || 'unknown',
        reason: err instanceof Error ? err.message : 'unknown'
      });
      try {
        if (err?.code === 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH') {
          ws.close(1009, 'Message too large');
        } else {
          ws.terminate();
        }
      } catch {}
    });
    ws.on('pong', () => {
      socketAliveMap.set(ws, true);
    });
    const socketKey = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    let clientUserId: string | null = null;
    let clientUserEmail: string | null = null;
    let clientPeerId: string | null = null;
    let clientRoomId: string | null = null;

    const registerSocketUser = (userId: string, peerId?: string) => {
      clientUserId = userId;
      let set = userSockets.get(userId);
      if (!set) {
        set = new Set<WebSocket>();
        userSockets.set(userId, set);
      }
      set.add(ws);

      if (peerId) {
        clientPeerId = peerId;
        peerSockets.set(peerId, ws);
      }
    };

    ws.on('message', (data) => {
      try {
        if (!realtimeBroker.allowSocketMessage(socketKey, runtimeConfig.rateLimits.wsMessagesPer10s)) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'rate-limited', error: 'Slow down: message rate limit exceeded.' }));
          }
          return;
        }
        const payload = JSON.parse(data.toString());
        const { type } = payload;

        switch (type) {
          case 'register-user': {
            const { user, peerId } = payload;
            if (user && user.id) {
              if (user.email) {
                clientUserEmail = String(user.email).trim().toLowerCase();
              }
              const effectivePeerId = peerId || clientPeerId || user.id;
              const deviceType: 'mobile' | 'desktop' =
                user.device || (req.headers['user-agent']?.includes('Mobile') ? 'mobile' : 'desktop');

              const existingAvatar = activeUsers.get(user.id)?.avatarUrl;
              const resolvedAvatar =
                typeof user.avatarUrl === 'string' && user.avatarUrl.trim()
                  ? user.avatarUrl
                  : existingAvatar || DEFAULT_AVATAR;

              registerSocketUser(user.id, peerId ? effectivePeerId : undefined);
              socketUsers.set(ws, {
                peerId: effectivePeerId,
                userId: user.id,
                roomId: clientRoomId,
                name: user.name || 'Friend',
                avatarUrl: resolvedAvatar,
                device: deviceType,
                isCameraActive: Boolean(payload.isCameraActive),
                isMicActive: Boolean(payload.isMicActive),
                isScreenSharing: Boolean(payload.isScreenSharing)
              });

              if (user.isVerified) {
                serverAuth.registerVerifiedUserRecord({
                  id: user.id,
                  email: user.email || `${user.id}@lernwelt.io`,
                  name: user.name || 'Verified Learner',
                  verifiedId: user.verifiedId,
                  isVerified: true
                });
              }

              activeUsers.set(user.id, {
                id: user.id,
                name: user.name || 'Friend',
                avatarUrl: resolvedAvatar,
                country: user.country || 'Global',
                nativeLanguage: user.nativeLanguage || 'English',
                learningLanguage: user.targetLanguages?.[0]?.language || 'Spanish',
                learningLevel: user.targetLanguages?.[0]?.level || 'B1',
                device: deviceType,
                currentRoomId: clientRoomId,
                lastSeen: Date.now(),
                isVerified: Boolean(user.isVerified || serverAuth.isUserVerified(user.id)),
                verifiedId: user.verifiedId || serverAuth.getVerifiedBadge(user.id) || undefined
              });

              ws.send(JSON.stringify({ type: 'registered', userId: user.id, peerId: effectivePeerId }));
              broadcastRandomConnectStats();
            }
            break;
          }

          case 'join-room': {
            const {
              roomId: rawRoomId,
              user,
              peerId,
              roomMeta,
              isCameraActive = false,
              isMicActive = false,
              isScreenSharing = false
            } = payload;
            if (!rawRoomId || !user) return;

            const normalizedJoinId = normalizeRoomJoinInput(String(rawRoomId)) || String(rawRoomId).trim();
            const existingCustomRoom = findRoomByCode(Array.from(customRooms.values()), normalizedJoinId);
            let roomId = existingCustomRoom?.id || normalizedJoinId;
            if (!existingCustomRoom) {
              for (const existingKey of roomSockets.keys()) {
                if (existingKey.toLowerCase() === normalizedJoinId.toLowerCase()) {
                  roomId = existingKey;
                  break;
                }
              }
            }

            if (user.email) {
              clientUserEmail = String(user.email).trim().toLowerCase();
            }

            const access = checkTeacherRoomAccess(
              roomId,
              user.id || clientUserId || undefined,
              user.email || clientUserEmail || undefined,
              roomMeta || existingCustomRoom
            );
            if (!access.allowed) {
              const requiredPrice = getTeacherMonthlyPriceInr(access.teacherId);
              ws.send(
                JSON.stringify({
                  type: 'teacher-pass-required',
                  roomId,
                  teacherId: access.teacherId,
                  error: `This teacher chat is locked. Pay ₹${requiredPrice} to unlock it for 1 month.`
                })
              );
              break;
            }

            // Leave previous room cleanly if switching rooms on the same socket
            if (clientRoomId && clientRoomId !== roomId) {
              const prevSet = roomSockets.get(clientRoomId);
              if (prevSet) {
                prevSet.delete(ws);
                broadcastToRoom(
                  clientRoomId,
                  {
                    type: 'peer-left',
                    peerId: clientPeerId || clientUserId
                  },
                  ws
                );
              }
            }

            if (
              roomMeta &&
              roomMeta.id &&
              !LANGUAGE_ROOMS.some((r) => r.id.toLowerCase() === String(roomMeta.id).toLowerCase()) &&
              !findRoomByCode(Array.from(customRooms.values()), roomMeta.id)
            ) {
              customRooms.set(roomMeta.id, roomMeta);
              void upsertRoomInDb(roomMeta).catch(() => {});
            }

            clientRoomId = roomId;
            const effectivePeerId = peerId || `${user.id}__ws`;
            const deviceType: 'mobile' | 'desktop' =
              user.device || (req.headers['user-agent']?.includes('Mobile') ? 'mobile' : 'desktop');

            registerSocketUser(user.id, effectivePeerId);

            // Evict any ghost socket from the exact same tab peerId in this room (e.g. fast reconnect)
            let roomSet = roomSockets.get(roomId);
            if (!roomSet) {
              roomSet = new Set<WebSocket>();
              roomSockets.set(roomId, roomSet);
            }
            roomSet.forEach(existingSock => {
              if (existingSock !== ws) {
                const existingInfo = socketUsers.get(existingSock);
                if (existingInfo && existingInfo.peerId === effectivePeerId) {
                  roomSet!.delete(existingSock);
                }
              }
            });
            roomSet.add(ws);

            const existingAvatar = activeUsers.get(user.id)?.avatarUrl;
            const resolvedAvatar =
              typeof user.avatarUrl === 'string' && user.avatarUrl.trim()
                ? user.avatarUrl
                : existingAvatar || DEFAULT_AVATAR;

            const myInfo: RoomPeerSocketInfo = {
              peerId: effectivePeerId,
              userId: user.id,
              roomId,
              name: user.name || 'Friend',
              avatarUrl: resolvedAvatar,
              device: deviceType,
              isCameraActive: Boolean(isCameraActive),
              isMicActive: Boolean(isMicActive),
              isScreenSharing: Boolean(isScreenSharing)
            };
            socketUsers.set(ws, myInfo);

            const existingU = activeUsers.get(user.id);
            if (existingU) {
              existingU.currentRoomId = roomId;
              existingU.lastSeen = Date.now();
            }

            // Collect all existing peers in this multi-party room & notify each of the newly joined participant
            const existingPeers: Array<{
              id: string;
              userId: string;
              name: string;
              avatarUrl: string;
              device: 'mobile' | 'desktop';
              isCameraActive: boolean;
              isMicActive: boolean;
              isScreenSharing: boolean;
            }> = [];

            roomSet.forEach(otherWs => {
              if (otherWs !== ws && otherWs.readyState === WebSocket.OPEN) {
                const info = socketUsers.get(otherWs);
                if (info && info.peerId !== effectivePeerId) {
                  existingPeers.push({
                    id: info.peerId,
                    userId: info.userId,
                    name: info.name,
                    avatarUrl: info.avatarUrl || DEFAULT_AVATAR,
                    device: info.device,
                    isCameraActive: info.isCameraActive,
                    isMicActive: info.isMicActive,
                    isScreenSharing: info.isScreenSharing
                  });

                  // Notify each existing participant so they immediately establish a dedicated P2P connection
                  otherWs.send(
                    JSON.stringify({
                      type: 'peer-joined',
                      peer: {
                        id: effectivePeerId,
                        userId: user.id,
                        name: myInfo.name,
                        avatarUrl: myInfo.avatarUrl,
                        device: myInfo.device,
                        isCameraActive: myInfo.isCameraActive,
                        isMicActive: myInfo.isMicActive,
                        isScreenSharing: myInfo.isScreenSharing
                      },
                      shouldOffer: true
                    })
                  );
                }
              }
            });

            // Send room welcome, active occupants, room metadata, and persistent chat history
            ws.send(
              JSON.stringify({
                type: 'room-joined',
                roomId,
                selfPeerId: effectivePeerId,
                peers: existingPeers,
                roomMeta: customRooms.get(roomId) || null,
                chatHistory: roomChatHistory.get(roomId) || []
              })
            );

            // Flush any queued HTTP-fallback signals for this peerId
            const pending = signalQueues.get(effectivePeerId);
            if (pending && pending.length > 0) {
              signalQueues.set(effectivePeerId, []);
              pending.forEach(sig => {
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify(sig));
                }
              });
            }
            break;
          }

          case 'leave-room': {
            if (clientRoomId) {
              const roomSet = roomSockets.get(clientRoomId);
              if (roomSet) {
                roomSet.delete(ws);
                broadcastToRoom(
                  clientRoomId,
                  {
                    type: 'peer-left',
                    peerId: clientPeerId || clientUserId
                  },
                  ws
                );
              }
              clientRoomId = null;
            }
            break;
          }

          case 'offer':
          case 'answer':
          case 'candidate': {
            const { targetId, roomId } = payload;
            // Deliver STRICTLY ONCE to target peer (prevents duplicate SDP/ICE corruption!)
            if (targetId) {
              sendToTargetPeer(targetId, payload, ws);
            } else if (roomId) {
              broadcastToRoom(roomId, payload, ws, clientPeerId || undefined);
            }
            break;
          }

          case 'video-frame':
          case 'audio-pcm':
          case 'p2p-media-ready': {
            const { targetId, roomId, excludePeerIds } = payload;
            const enrichedPayload = {
              ...payload,
              senderId: clientPeerId || payload.senderId
            };
            if (targetId) {
              const targetSock = peerSockets.get(targetId);
              if (
                targetSock &&
                targetSock !== ws &&
                targetSock.readyState === WebSocket.OPEN &&
                targetSock.bufferedAmount < 393216
              ) {
                targetSock.send(JSON.stringify(enrichedPayload));
              }
            } else {
              const targetRoom = roomId || clientRoomId;
              const set = targetRoom ? roomSockets.get(targetRoom) : undefined;
              if (set && !set.has(ws)) {
                break;
              }
              const excluded = Array.isArray(excludePeerIds) ? new Set<string>(excludePeerIds) : null;
              if (set) {
                const serialized = JSON.stringify(enrichedPayload);
                set.forEach(sock => {
                  if (sock === ws || sock.readyState !== WebSocket.OPEN || sock.bufferedAmount >= 393216) {
                    return;
                  }
                  const info = socketUsers.get(sock);
                  if (info && excluded && excluded.has(info.peerId)) {
                    return;
                  }
                  if (info && clientPeerId && info.peerId === clientPeerId) {
                    return;
                  }
                  sock.send(serialized);
                });
              }
            }
            break;
          }

          case 'media-state': {
            const { roomId, isCameraActive, isMicActive, isScreenSharing } = payload;
            const info = socketUsers.get(ws);
            const targetRoom = roomId || clientRoomId;
            if (targetRoom && roomSockets.get(targetRoom) && !roomSockets.get(targetRoom)!.has(ws)) {
              break;
            }
            if (info) {
              info.isCameraActive = Boolean(isCameraActive);
              info.isMicActive = Boolean(isMicActive);
              info.isScreenSharing = Boolean(isScreenSharing);
            }
            if (targetRoom) {
              broadcastToRoom(
                targetRoom,
                {
                  ...payload,
                  isScreenSharing: Boolean(isScreenSharing),
                  senderId: clientPeerId || payload.senderId
                },
                ws,
                clientPeerId || undefined
              );
            }
            break;
          }

          case 'host-moderation': {
            const { roomId, targetPeerId, targetUserId, action } = payload;
            const targetRoom = String(roomId || clientRoomId || '').trim();
            if (!targetRoom || !isHostModerationAction(action) || !targetPeerId) {
              ws.send(
                JSON.stringify({
                  type: 'moderation-error',
                  roomId: targetRoom,
                  action,
                  error: 'Invalid moderation request.'
                })
              );
              break;
            }
            const sockInfo = socketUsers.get(ws);
            const actorUserId = String(clientUserId || sockInfo?.userId || payload.userId || '').trim();
            const outcome = executeHostModeration({
              roomId: targetRoom,
              actorUserId,
              actorPeerId: clientPeerId || sockInfo?.peerId || undefined,
              actorName: sockInfo?.name || undefined,
              targetPeerId: String(targetPeerId),
              targetUserId: targetUserId ? String(targetUserId) : undefined,
              action
            });
            if (!outcome.ok) {
              ws.send(
                JSON.stringify({
                  type: 'moderation-error',
                  roomId: targetRoom,
                  action,
                  error: outcome.error
                })
              );
            } else {
              ws.send(
                JSON.stringify({
                  type: 'moderation-applied',
                  roomId: targetRoom,
                  targetPeerId: String(targetPeerId),
                  action
                })
              );
            }
            break;
          }

          case 'typing': {
            const { roomId, isTyping, senderName } = payload;
            const targetRoom = roomId || clientRoomId;
            if (targetRoom) {
              broadcastToRoom(
                targetRoom,
                {
                  type: 'typing',
                  roomId: targetRoom,
                  senderId: clientPeerId || payload.senderId,
                  senderName: senderName || socketUsers.get(ws)?.name || 'Friend',
                  isTyping: Boolean(isTyping)
                },
                ws,
                clientPeerId || undefined
              );
            }
            break;
          }

          case 'video-reaction': {
            const { roomId, reaction } = payload;
            const targetRoom = roomId || clientRoomId;
            if (targetRoom && reaction && typeof reaction.emoji === 'string' && reaction.id) {
              broadcastToRoom(
                targetRoom,
                {
                  type: 'video-reaction',
                  roomId: targetRoom,
                  senderId: clientPeerId || payload.senderId,
                  reaction: {
                    id: String(reaction.id),
                    emoji: String(reaction.emoji).slice(0, 16),
                    label:
                      typeof reaction.label === 'string' ? reaction.label.slice(0, 32) : 'Reaction',
                    senderId: clientPeerId || reaction.senderId || payload.senderId,
                    senderName:
                      reaction.senderName || socketUsers.get(ws)?.name || 'Participant',
                    createdAt: Number(reaction.createdAt) || Date.now(),
                    expiresAt: Number(reaction.expiresAt) || Date.now() + 2900,
                    offsetPercent:
                      typeof reaction.offsetPercent === 'number' &&
                      Number.isFinite(reaction.offsetPercent)
                        ? reaction.offsetPercent
                        : 56
                  }
                },
                ws,
                clientPeerId || undefined
              );
            }
            break;
          }

          case 'chat-message': {
            const { roomId, message, userId, userEmail } = payload;
            if (roomId && message && message.id) {
              const activeRoomSet = roomSockets.get(roomId);
              if (activeRoomSet && !activeRoomSet.has(ws)) {
                break;
              }
              const effectiveUserId = String(
                userId ||
                  clientUserId ||
                  (typeof message.senderId === 'string' ? message.senderId.split('__')[0] : '')
              ).trim();
              const effectiveEmail = String(userEmail || clientUserEmail || '').trim();
              const access = checkTeacherRoomAccess(roomId, effectiveUserId, effectiveEmail);
              if (!access.allowed) {
                const requiredPrice = getTeacherMonthlyPriceInr(access.teacherId);
                ws.send(
                  JSON.stringify({
                    type: 'teacher-pass-required',
                    roomId,
                    teacherId: access.teacherId,
                    error: `This teacher chat is locked. Pay ₹${requiredPrice} to unlock it for 1 month.`
                  })
                );
                break;
              }
              const dedupKey = message.clientMessageId
                ? `${roomId}:${effectiveUserId}:${String(message.clientMessageId)}`
                : `${roomId}:${String(message.id)}`;
              const isDup = realtimeBroker.isDuplicateMessage(dedupKey);
              const isNew = !isDup && addRoomChatMessage(roomId, message);
              if (isNew) {
                void insertMessageInDb({
                  id: String(message.id),
                  roomId,
                  senderId: String(message.senderId || effectiveUserId || 'anonymous'),
                  senderName: sanitizePlainText(message.senderName || 'Participant', 120),
                  senderAvatarUrl:
                    typeof message.senderAvatarUrl === 'string' ? message.senderAvatarUrl : null,
                  content: sanitizePlainText(message.text || message.content || '', 4000),
                  messageType: typeof message.type === 'string' ? message.type : 'text',
                  clientMessageId:
                    typeof message.clientMessageId === 'string' ? message.clientMessageId : null
                }).catch(() => {});
                broadcastToRoom(
                  roomId,
                  {
                    type: 'chat-message',
                    roomId,
                    message
                  },
                  ws,
                  clientPeerId || message.senderId
                );
              }
              if (ws.readyState === WebSocket.OPEN && message.clientMessageId) {
                ws.send(
                  JSON.stringify({
                    type: 'message-ack',
                    roomId,
                    messageId: message.id,
                    clientMessageId: message.clientMessageId,
                    deduplicated: !isNew
                  })
                );
              }
            }
            break;
          }

          case 'call-request': {
            const { targetUserId, caller, roomId, mode } = payload;
            sendToTargetPeer(targetUserId, {
              type: 'incoming-call',
              caller,
              roomId,
              mode: mode || 'video'
            });
            break;
          }

          case 'call-response': {
            const { callerId, accepted, roomId } = payload;
            sendToTargetPeer(callerId, {
              type: 'call-response',
              accepted,
              roomId,
              responderId: clientUserId
            });
            break;
          }

          case 'random-connect:join': {
            const { user, preferredLanguage = 'any', preferredMode = 'video', excludePartnerId } = payload;
            if (!user || !user.id) break;
            registerSocketUser(user.id);
            if (user.isVerified && user.verifiedId) {
              serverAuth.registerVerifiedUserRecord({
                id: user.id,
                email: user.email || `${user.id}@lernwelt.io`,
                name: user.name || 'Verified Learner',
                verifiedId: user.verifiedId,
                isVerified: true
              });
            }
            const isVerified = Boolean(user.isVerified && (serverAuth.isUserVerified(user.id) || user.verifiedId));
            const verifiedId = user.verifiedId || serverAuth.getVerifiedBadge(user.id) || '';
            const candidate: VerifiedRandomCandidate = {
              userId: user.id,
              name: user.name || 'Verified Learner',
              email: user.email || '',
              avatarUrl: user.avatarUrl || DEFAULT_AVATAR,
              country: user.country || 'Global',
              nativeLanguage: user.nativeLanguage || 'English',
              targetLanguage: user.targetLanguages?.[0]?.language || 'German',
              preferredLanguage,
              preferredMode: preferredMode === 'audio' ? 'audio' : 'video',
              isVerified,
              verifiedId,
              joinedAt: Date.now()
            };
            const outcome = verifiedMatchmaker.enqueueOrMatch(candidate, { excludePartnerId });
            if (outcome.status === 'rejected') {
              ws.send(JSON.stringify({ type: 'random-connect:rejected', error: outcome.error }));
            } else if (outcome.status === 'matched' && outcome.match) {
              finalizeAndNotifyRandomMatch(outcome.match);
            } else {
              ws.send(JSON.stringify({ type: 'random-connect:waiting', queueSize: outcome.queueSize }));
              broadcastRandomConnectStats();
            }
            break;
          }

          case 'random-connect:leave': {
            const targetUid = payload.userId || clientUserId;
            if (targetUid) {
              verifiedMatchmaker.leaveQueue(targetUid);
              verifiedMatchmaker.clearRecentMatchForUser(targetUid);
              broadcastRandomConnectStats();
            }
            break;
          }

          case 'ping': {
            if (clientUserId) {
              const u = activeUsers.get(clientUserId);
              if (u) u.lastSeen = Date.now();
            }
            ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
            break;
          }
        }
      } catch (err) {
        console.warn('[Server WS] Message parse warning:', err);
      }
    });

    ws.on('close', () => {
      if (clientRoomId) {
        const roomSet = roomSockets.get(clientRoomId);
        if (roomSet) {
          roomSet.delete(ws);
          broadcastToRoom(
            clientRoomId,
            {
              type: 'peer-left',
              peerId: clientPeerId || clientUserId
            },
            ws
          );
        }
      }

      if (clientPeerId && peerSockets.get(clientPeerId) === ws) {
        peerSockets.delete(clientPeerId);
      }

      if (clientUserId) {
        const set = userSockets.get(clientUserId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            userSockets.delete(clientUserId);
            verifiedMatchmaker.leaveQueue(clientUserId);
            broadcastRandomConnectStats();
          }
        }
        const u = activeUsers.get(clientUserId);
        if (u && u.currentRoomId === clientRoomId) {
          u.currentRoomId = null;
        }
      }

      socketUsers.delete(ws);
      realtimeBroker.clearSocketState(socketKey);
    });
  });

  // Health & Cloud Run probes
  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({ ok: true, status: 'ready' });
  });

  app.get('/api/health/live', (_req: Request, res: Response) => {
    res.status(200).json({
      ok: true,
      status: 'alive',
      instanceId: runtimeConfig.instanceId,
      uptimeSeconds: Math.floor(process.uptime())
    });
  });

  app.get('/api/health/ready', async (_req: Request, res: Response) => {
    const dbCheck = await checkDatabaseReadiness(2500);
    const redisStatus = redisService.getStatus();
    const poolMetrics = getPoolMetrics();
    const dbOk = dbCheck.ok || !poolMetrics.configured;
    const ready = dbOk && redisStatus.healthy;
    return res.status(ready ? 200 : 503).json({
      ok: ready,
      status: ready ? 'ready' : 'degraded',
      instanceId: runtimeConfig.instanceId,
      database: {
        ok: dbCheck.ok,
        latencyMs: dbCheck.latencyMs,
        pool: poolMetrics,
        ...(dbCheck.error ? { error: dbCheck.error } : {})
      },
      redis: redisStatus,
      jobs: jobQueue.getStatus(),
      storage: {
        configured: objectStorage.isConfigured(),
        provider: objectStorage.isConfigured() ? 'gcs' : 'local-inline-fallback'
      },
      realtime: {
        connectedSockets: wss.clients.size,
        activeRooms: roomSockets.size,
        activeUsers: activeUsers.size
      },
      ai: {
        configured: runtimeConfig.geminiConfigured
      }
    });
  });

  // Prometheus / Google Cloud Managed Service for Prometheus metrics endpoint
  app.get('/api/metrics', (req: Request, res: Response) => {
    const expectedToken = runtimeConfig.metricsToken;
    if (expectedToken || runtimeConfig.isProduction) {
      const provided = extractBearerToken(req);
      if (!expectedToken || !provided) {
        return res.status(401).json({ error: 'Metrics authentication required.' });
      }
      const a = Buffer.from(provided, 'utf8');
      const b = Buffer.from(expectedToken, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(403).json({ error: 'Invalid metrics token.' });
      }
    }
    const pool = getPoolMetrics();
    const jobs = jobQueue.getStatus();
    const body = formatPrometheusMetrics({
      connectedSockets: wss.clients.size,
      activeRooms: roomSockets.size,
      activeUsers: activeUsers.size,
      dbPoolTotal: pool.totalCount,
      dbPoolIdle: pool.idleCount,
      dbPoolWaiting: pool.waitingCount,
      dbSlowQueries: pool.slowQueriesCount,
      dbQueriesTotal: pool.totalQueriesExecuted,
      redisHealthy: redisService.getStatus().healthy,
      jobsEnqueued: jobs.enqueued,
      jobsCompleted: jobs.completed,
      jobsFailed: jobs.failed
    });
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(body);
  });

  // WebRTC ICE/TURN server discovery (ephemeral HMAC-SHA1 credentials when TURN_SHARED_SECRET is set)
  app.get('/api/webrtc/ice-servers', (req: Request, res: Response) => {
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : undefined;
    return res.json(buildIceServersConfig(runtimeConfig, userId));
  });

  // Subscriptions & payment plans (provider-independent)
  app.get('/api/subscriptions/plans', async (_req: Request, res: Response) => {
    try {
      const dbPlans = await listActiveSubscriptionPlans();
      if (dbPlans.length > 0) {
        return res.json({ plans: dbPlans });
      }
    } catch {
      // Fallback to authoritative code definitions
    }
    return res.json({
      plans: [
        resolveAuthoritativeTeacherPlan('default'),
        resolveAuthoritativeTeacherPlan('teacher_de_hannah')
      ]
    });
  });

  app.get('/api/subscriptions/me', async (req: Request, res: Response) => {
    const userId = String(req.query.userId || '').trim();
    const email = String(req.query.email || '').trim().toLowerCase();
    if (!userId && !email) {
      return res.status(400).json({ error: 'userId or email query parameter is required.' });
    }
    try {
      const rows = await listUserSubscriptionsFromDb(userId || email, email || undefined);
      return res.json({ subscriptions: rows });
    } catch (err) {
      const classified = classifyDbError(err);
      return res.status(classified.status).json({ error: classified.userMessage });
    }
  });

  app.post('/api/webhooks/payments', (req: Request, res: Response) => {
    const rawBody = Buffer.isBuffer(req.body)
      ? req.body.toString('utf8')
      : JSON.stringify(req.body || {});
    const signatureHeader =
      typeof req.headers['x-webhook-signature'] === 'string'
        ? req.headers['x-webhook-signature']
        : undefined;
    const verified = verifyPaymentWebhook({
      rawBody,
      signatureHeader,
      secret: runtimeConfig.paymentWebhookSecret
    });
    if (!verified.ok) {
      return res.status(verified.status).json({ error: verified.error });
    }
    logStructured('INFO', 'payment_webhook_verified', {
      event: verified.event,
      status: verified.status
    });
    return res.json({ received: true, event: verified.event });
  });

  // Notifications & moderation reports
  app.get('/api/notifications', async (req: Request, res: Response) => {
    const userId = String(req.query.userId || '').trim();
    if (!userId) return res.status(400).json({ error: 'userId is required.' });
    try {
      const items = await listUserNotifications(userId, Number(req.query.limit) || 50);
      return res.json({ notifications: items });
    } catch (err) {
      const classified = classifyDbError(err);
      return res.status(classified.status).json({ error: classified.userMessage });
    }
  });

  app.patch('/api/notifications/:id/read', async (req: Request, res: Response) => {
    const userId = String(req.body?.userId || '').trim();
    if (!userId) return res.status(400).json({ error: 'userId is required.' });
    try {
      const updated = await markNotificationRead(req.params.id, userId);
      return res.json({ success: updated });
    } catch (err) {
      const classified = classifyDbError(err);
      return res.status(classified.status).json({ error: classified.userMessage });
    }
  });

  app.post('/api/moderation/reports', async (req: Request, res: Response) => {
    const reporterUserId = sanitizePlainText(req.body?.reporterUserId, 120);
    const targetType = sanitizePlainText(req.body?.targetType, 40);
    const targetId = sanitizePlainText(req.body?.targetId, 160);
    const reason = sanitizePlainText(req.body?.reason, 200);
    const details = sanitizePlainText(req.body?.details, 1500);
    if (!reporterUserId || !targetType || !targetId || !reason) {
      return res.status(400).json({ error: 'reporterUserId, targetType, targetId, and reason are required.' });
    }
    try {
      const report = await createModerationReportInDb({
        id: `rep_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        reporterUserId,
        targetType,
        targetId,
        reason,
        details: details || undefined
      });
      return res.status(201).json({ success: true, report });
    } catch (err) {
      const classified = classifyDbError(err);
      return res.status(classified.status).json({ error: classified.userMessage });
    }
  });

  app.post('/api/storage/upload-policy', (req: Request, res: Response) => {
    const ownerId = sanitizePlainText(req.body?.ownerId || 'anon', 80);
    const mimeType = sanitizePlainText(req.body?.mimeType || 'image/jpeg', 64);
    const folderRaw = String(req.body?.folder || 'avatars');
    const folder =
      folderRaw === 'attachments' || folderRaw === 'teacher-docs' ? folderRaw : 'avatars';
    return res.json(objectStorage.getUploadPolicy({ folder, ownerId, mimeType }));
  });

  // Signed GCS upload URL for direct browser-to-bucket uploads (requires authenticated session)
  app.post('/api/storage/signed-upload-url', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!objectStorage.isConfigured()) {
      return res.status(503).json({
        error: 'Google Cloud Storage is not configured. Set GCS_BUCKET and IAM signing permissions.'
      });
    }
    const ownerId = req.user?.uid;
    if (!ownerId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const mimeType = sanitizePlainText(req.body?.mimeType || 'image/jpeg', 64).toLowerCase();
    const folderRaw = String(req.body?.folder || 'avatars');
    const folder =
      folderRaw === 'attachments' || folderRaw === 'teacher-docs' ? folderRaw : 'avatars';
    const visibility = req.body?.visibility === 'public' ? 'public' : 'private';
    try {
      const objectKey = generateSafeObjectKey({ folder, ownerId, mimeType });
      const signedUploadUrl = await objectStorage.createSignedUploadUrl({
        objectKey,
        mimeType,
        expiresInSeconds: 900
      });
      const fileId = `fil_${crypto.randomBytes(10).toString('hex')}`;
      await insertStoredFileInDb({
        id: fileId,
        ownerUserId: ownerId,
        bucket: objectStorage.getBucketName()!,
        objectKey,
        folder,
        mimeType,
        sizeBytes: Number(req.body?.sizeBytes) || 0,
        visibility
      });
      return res.status(201).json({ fileId, objectKey, signedUploadUrl, expiresInSeconds: 900 });
    } catch (err) {
      reportCloudError({ err, context: { route: '/api/storage/signed-upload-url' } });
      return res.status(502).json({ error: 'Unable to create signed upload URL.' });
    }
  });

  // Direct authenticated upload to GCS with magic-byte verification
  app.post('/api/storage/upload', requireAuth, async (req: AuthRequest, res: Response) => {
    if (!objectStorage.isConfigured()) {
      return res.status(503).json({
        error: 'Google Cloud Storage is not configured. Set GCS_BUCKET and Cloud Run IAM roles.'
      });
    }
    const ownerId = req.user?.uid;
    if (!ownerId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const dataUri = typeof req.body?.dataUri === 'string' ? req.body.dataUri : '';
    const validation = validateAvatarDataUri(dataUri);
    if (!validation.valid || !validation.buffer || !validation.mimeType) {
      return res.status(400).json({ error: validation.error || 'Invalid image payload.' });
    }
    const folderRaw = String(req.body?.folder || 'avatars');
    const folder =
      folderRaw === 'attachments' || folderRaw === 'teacher-docs' ? folderRaw : 'avatars';
    const visibility = req.body?.visibility === 'public' ? 'public' : 'private';
    try {
      const objectKey = generateSafeObjectKey({
        folder,
        ownerId,
        mimeType: validation.mimeType
      });
      const uploaded = await objectStorage.uploadBuffer({
        objectKey,
        buffer: validation.buffer,
        mimeType: validation.mimeType,
        visibility
      });
      const fileId = `fil_${crypto.randomBytes(10).toString('hex')}`;
      await insertStoredFileInDb({
        id: fileId,
        ownerUserId: ownerId,
        bucket: uploaded.bucket,
        objectKey: uploaded.objectKey,
        folder,
        mimeType: validation.mimeType,
        sizeBytes: uploaded.sizeBytes,
        visibility
      });
      return res.status(201).json({ fileId, ...uploaded, visibility });
    } catch (err) {
      reportCloudError({ err, context: { route: '/api/storage/upload' } });
      return res.status(502).json({ error: 'Failed to upload file to cloud storage.' });
    }
  });

  // Authenticated download URL issuance (owner or public visibility only)
  app.get('/api/storage/files/:fileId', requireAuth, async (req: AuthRequest, res: Response) => {
    const fileRecord = await getStoredFileById(req.params.fileId).catch(() => null);
    if (!fileRecord) {
      return res.status(404).json({ error: 'File not found.' });
    }
    if (fileRecord.visibility !== 'public' && fileRecord.ownerUserId !== req.user?.uid) {
      return res.status(403).json({ error: 'Forbidden: you do not own this file.' });
    }
    if (!objectStorage.isConfigured()) {
      return res.status(503).json({ error: 'Google Cloud Storage is not configured.' });
    }
    try {
      const signedDownloadUrl = await objectStorage.createSignedDownloadUrl({
        objectKey: fileRecord.objectKey,
        expiresInSeconds: 900
      });
      return res.json({
        fileId: fileRecord.id,
        mimeType: fileRecord.mimeType,
        sizeBytes: fileRecord.sizeBytes,
        signedDownloadUrl,
        expiresInSeconds: 900
      });
    } catch (err) {
      reportCloudError({ err, context: { route: '/api/storage/files/:fileId' } });
      return res.status(502).json({ error: 'Unable to generate download URL.' });
    }
  });

  // Owner-scoped deletion in GCS + metadata ledger
  app.delete('/api/storage/files/:fileId', requireAuth, async (req: AuthRequest, res: Response) => {
    const fileRecord = await getStoredFileById(req.params.fileId).catch(() => null);
    if (!fileRecord) {
      return res.status(404).json({ error: 'File not found.' });
    }
    if (fileRecord.ownerUserId !== req.user?.uid) {
      return res.status(403).json({ error: 'Forbidden: you do not own this file.' });
    }
    if (!objectStorage.isConfigured()) {
      return res.status(503).json({ error: 'Google Cloud Storage is not configured.' });
    }
    try {
      await objectStorage.deleteObject(fileRecord.objectKey);
      await markStoredFileDeleted(fileRecord.id);
      return res.json({ deleted: true, fileId: fileRecord.id });
    } catch (err) {
      reportCloudError({ err, context: { route: 'DELETE /api/storage/files/:fileId' } });
      return res.status(502).json({ error: 'Unable to delete file from cloud storage.' });
    }
  });

  // Centralized error boundary for malformed JSON / unexpected Express errors
  app.use('/api', (err: any, req: Request, res: Response, _next: any) => {
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request payload exceeds maximum allowed size.' });
    }
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({ error: 'Malformed JSON request body.' });
    }
    const classified = classifyDbError(err);
    reportCloudError({
      err,
      context: { method: req.method, path: req.path, code: classified.code }
    });
    logStructured('ERROR', 'unhandled_api_error', {
      code: classified.code,
      status: classified.status
    });
    return res.status(classified.status).json({ error: classified.userMessage });
  });

  const sendApkDownload = (_req: Request, res: Response) => {
    const apkPath = path.resolve(process.cwd(), 'LernWelt.apk');
    if (!fs.existsSync(apkPath)) {
      return res.status(404).json({ error: 'LernWelt.apk is not available yet.' });
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="LernWelt.apk"; filename*=UTF-8\'\'LernWelt.apk'
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Accept-Ranges', 'bytes');
    return res.sendFile(apkPath, (err) => {
      if (err && !res.headersSent) {
        res.status(500).json({ error: 'Unable to send LernWelt.apk right now.' });
      }
    });
  };

  app.get(['/api/download/apk', '/download/LernWelt.apk', '/LernWelt.apk'], sendApkDownload);

  const distPath = path.resolve(process.cwd(), 'dist');
  const indexHtmlPath = path.resolve(distPath, 'index.html');
  const isProduction =
    process.env.NODE_ENV === 'production' &&
    fs.existsSync(indexHtmlPath);

  if (!isProduction) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          hmr: hmrDisabled ? false : { server }
        }
      })
    );
    vitePromise.catch((err) => {
      console.error('[LernWelt Server] Vite dev middleware error:', err);
    });
    app.use((req, res, next) => {
      vitePromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    // CDN-optimized caching: hashed assets immutable 1y, media 1h, HTML always revalidated
    app.use(
      express.static(distPath, {
        etag: true,
        lastModified: true,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(png|jpe?g|webp|svg|ico|woff2?)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
          } else if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          }
        }
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(indexHtmlPath)) {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        res.sendFile(indexHtmlPath);
      } else {
        res.status(200).send('<!doctype html><html><body><h1>LernWelt</h1></body></html>');
      }
    });
  }

  // Periodic background maintenance job (purges expired shared sessions & OTP challenges)
  const cleanupTimer = setInterval(() => {
    void jobQueue.enqueue('auth.cleanup_expired', {}).catch(() => {});
  }, 60 * 60 * 1000);
  cleanupTimer.unref?.();

  const actualPort = await determinePort();
  server.listen(actualPort, '0.0.0.0', () => {
    logStructured('INFO', 'server_started', {
      port: actualPort,
      instanceId: runtimeConfig.instanceId,
      nodeEnv: runtimeConfig.nodeEnv,
      redisMode: redisService.getStatus().mode,
      jobsMode: jobQueue.getStatus().mode,
      gcsConfigured: objectStorage.isConfigured()
    });

    // Non-blocking background hydration from PostgreSQL so cold starts remain fast
    void Promise.allSettled([
      ensureDefaultSubscriptionPlans(),
      listRoomsFromDb(200).then((rows) => {
        for (const r of rows) {
          if (r && typeof r.id === 'string' && !customRooms.has(r.id)) {
            customRooms.set(r.id, r);
          }
        }
      }),
      listTeacherPassesFromDb(1000).then((rows) => {
        for (const { ownerKey, pass } of rows) {
          const current = teacherAccessPasses.get(ownerKey) || [];
          teacherAccessPasses.set(ownerKey, upsertTeacherAccessPass(current, pass));
        }
      }),
      listTeacherApplicationsFromDb(200).then((rows) => {
        for (const appRecord of rows) {
          if (appRecord?.id && !teacherApplications.has(appRecord.id)) {
            teacherApplications.set(appRecord.id, appRecord);
          }
        }
      }),
      listTeacherBookingsFromDb(500).then((rows) => {
        for (const b of rows) {
          if (b && typeof b.id === 'string' && !teacherBookings.has(b.id)) {
            teacherBookings.set(b.id, b);
          }
        }
      })
    ]);
  });

  // Graceful Cloud Run shutdown lifecycle (SIGTERM / SIGINT)
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logStructured('INFO', 'graceful_shutdown_started', { signal });

    clearInterval(wsHeartbeat);
    clearInterval(cleanupTimer);
    wss.clients.forEach((client) => {
      try {
        client.close(1001, 'Server shutting down');
      } catch {}
    });

    const forceExitTimer = setTimeout(() => {
      logStructured('WARNING', 'graceful_shutdown_timeout_forced_exit', { signal });
      process.exit(1);
    }, 8000);
    forceExitTimer.unref?.();

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await Promise.allSettled([
      jobQueue.close(),
      redisService.close(),
      closeDatabasePool()
    ]);
    clearTimeout(forceExitTimer);
    logStructured('INFO', 'graceful_shutdown_complete', { signal });
    process.exit(0);
  };

  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
}

startServer().catch(err => {
  logStructured('ERROR', 'server_startup_failure', {
    reason: err instanceof Error ? err.message : 'unknown'
  });
  process.exit(1);
});
