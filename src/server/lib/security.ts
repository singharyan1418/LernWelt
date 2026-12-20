import crypto from 'node:crypto';
import helmet from 'helmet';
import cors from 'cors';
import type { NextFunction, Request, Response } from 'express';
import type { ZodSchema } from 'zod';
import { RedisService } from './redis.ts';

/**
 * Helmet security headers tuned for iframe-compatible preview & Cloud Run production.
 * Deliberately disables X-Frame-Options so AI Studio iframe preview remains functional
 * while applying nosniff, Referrer-Policy, HSTS (prod), and XSS-hardening headers.
 */
export function createSecurityHeadersMiddleware(isProduction: boolean) {
  return helmet({
    contentSecurityPolicy: false, // SPA relies on dynamic Google Fonts, Firebase & WebRTC endpoints
    crossOriginEmbedderPolicy: false, // Required for WebRTC media & external avatars
    crossOriginOpenerPolicy: false, // Required for Google OAuth / Firebase popup flows
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    frameguard: false, // Required for embedded iframe preview
    hsts: isProduction
      ? { maxAge: 31536000, includeSubDomains: true, preload: false }
      : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    xContentTypeOptions: true,
    xDnsPrefetchControl: { allow: false },
    xPoweredBy: false,
  });
}

/**
 * Explicit CORS allowlist (never wildcard with credentials).
 */
export function createCorsMiddleware(allowedOrigins: string[], isProduction: boolean) {
  const normalizedAllowlist = new Set(
    allowedOrigins.map((o) => o.trim().replace(/\/+$/, '').toLowerCase())
  );

  return cors({
    origin: (origin, callback) => {
      // Allow same-origin requests, server-to-server health checks, and mobile apps without Origin header
      if (!origin) return callback(null, true);
      const clean = origin.trim().replace(/\/+$/, '').toLowerCase();

      if (normalizedAllowlist.has(clean)) {
        return callback(null, true);
      }

      // Allow local dev origins outside production
      if (
        !isProduction &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)
      ) {
        return callback(null, true);
      }

      // Allow AI Studio preview/run.app origins matching current platform domain
      if (/^https:\/\/ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(clean)) {
        return callback(null, true);
      }

      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Request-Id',
      'X-Idempotency-Key',
      'X-Webhook-Signature',
    ],
    maxAge: 600,
  });
}

export function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

/**
 * Distributed-ready rate limiter backed by Redis (with automatic in-memory fallback).
 */
export function createRateLimiter(options: {
  redis: RedisService;
  bucket: string;
  maxRequests: number;
  windowMs: number;
  keyFn?: (req: Request) => string;
  message?: string;
}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const subject = options.keyFn ? options.keyFn(req) : extractClientIp(req);
      const key = `rl:${options.bucket}:${subject}`;
      const { count, resetAt } = await options.redis.incrementWindow(key, options.windowMs);
      const remaining = Math.max(0, options.maxRequests - count);

      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
      res.setHeader('X-RateLimit-Reset', String(Math.ceil(resetAt / 1000)));

      if (count > options.maxRequests) {
        const retryAfterSec = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({
          error: options.message || 'Too many requests. Please slow down and try again shortly.',
          retryAfterSeconds: retryAfterSec,
        });
      }
      return next();
    } catch {
      // Fail open on limiter store outage rather than taking down the API
      return next();
    }
  };
}

/**
 * Validates req.body against a Zod schema and returns clean 400 errors.
 */
export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return res.status(400).json({
        error: firstIssue
          ? `${firstIssue.path.join('.') || 'input'}: ${firstIssue.message}`
          : 'Invalid request payload.',
      });
    }
    req.body = parsed.data;
    return next();
  };
}

/**
 * Strips null bytes and control characters while preserving normal Unicode text.
 */
export function sanitizePlainText(input: unknown, maxLength: number = 2000): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

/**
 * Constant-time HMAC-SHA256 webhook signature verifier (Razorpay/Stripe/custom compatible).
 */
export function verifyHmacSignature(params: {
  rawPayload: string;
  signatureHeader: string | undefined;
  secret: string | undefined;
}): boolean {
  if (!params.secret || !params.signatureHeader) return false;
  try {
    const expectedHex = crypto
      .createHmac('sha256', params.secret)
      .update(params.rawPayload, 'utf8')
      .digest('hex');

    const provided = params.signatureHeader.replace(/^sha256=/i, '').trim().toLowerCase();
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const providedBuf = Buffer.from(provided, 'hex');
    if (expectedBuf.length !== providedBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, providedBuf);
  } catch {
    return false;
  }
}

/**
 * Rejects path traversal segments for storage keys and room/file identifiers.
 */
export function isSafeObjectKey(key: string): boolean {
  if (!key || key.length > 256) return false;
  if (key.includes('..') || key.includes('\\') || key.startsWith('/')) return false;
  return /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(key);
}
