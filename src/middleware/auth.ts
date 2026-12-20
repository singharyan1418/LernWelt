import { NextFunction, Request, Response } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthPrincipal {
  uid: string;
  email?: string;
  role: 'learner' | 'teacher' | 'admin';
  source: 'firebase' | 'session';
  emailVerified?: boolean;
  firebaseToken?: DecodedIdToken;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  principal?: AuthPrincipal;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization || req.headers.Authorization;
  if (typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match && match[1] ? match[1].trim() : null;
}

function resolveRole(decoded: DecodedIdToken): 'learner' | 'teacher' | 'admin' {
  const claimRole = (decoded as any).role;
  if (claimRole === 'admin' || claimRole === 'teacher') return claimRole;
  return 'learner';
}

/**
 * Strict Firebase ID Token authentication middleware.
 * Used for protected user-owned API routes (e.g., /api/study-tasks*).
 */
export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    req.principal = {
      uid: decodedToken.uid,
      email: decodedToken.email,
      role: resolveRole(decodedToken),
      source: 'firebase',
      emailVerified: Boolean(decodedToken.email_verified),
      firebaseToken: decodedToken,
    };
    return next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};

/**
 * Verifies a Firebase ID token without rejecting anonymous requests.
 */
export const optionalFirebaseAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  const token = extractBearerToken(req);
  if (token) {
    try {
      const decodedToken = await adminAuth.verifyIdToken(token);
      req.user = decodedToken;
      req.principal = {
        uid: decodedToken.uid,
        email: decodedToken.email,
        role: resolveRole(decodedToken),
        source: 'firebase',
        emailVerified: Boolean(decodedToken.email_verified),
        firebaseToken: decodedToken,
      };
    } catch {
      // Leave unauthenticated; route decides if auth is mandatory
    }
  }
  return next();
};

export type SessionTokenResolver = (
  token: string
) => { userId: string; email: string } | null;

/**
 * Unified optional auth resolver: accepts either a verified Firebase ID token
 * OR a server-issued LernWelt session token (sess_*) for backward compatibility.
 */
export function createOptionalPrincipalMiddleware(resolveSession: SessionTokenResolver) {
  return async (req: AuthRequest, _res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) return next();

    if (token.startsWith('sess_')) {
      const sess = resolveSession(token);
      if (sess) {
        req.principal = {
          uid: sess.userId,
          email: sess.email,
          role: 'learner',
          source: 'session',
          emailVerified: true,
        };
      }
      return next();
    }

    try {
      const decodedToken = await adminAuth.verifyIdToken(token);
      req.user = decodedToken;
      req.principal = {
        uid: decodedToken.uid,
        email: decodedToken.email,
        role: resolveRole(decodedToken),
        source: 'firebase',
        emailVerified: Boolean(decodedToken.email_verified),
        firebaseToken: decodedToken,
      };
    } catch {
      // Token may be a Google OAuth access token (used for Gmail dispatch) — do not crash
    }
    return next();
  };
}

/**
 * Helper to verify that a verified principal owns the target resource
 * (or holds admin role). Never trusts client-supplied userId when principal exists.
 */
export function isOwnerOrAdmin(
  principal: AuthPrincipal | undefined,
  resourceOwnerId?: string | null,
  resourceOwnerEmail?: string | null
): boolean {
  if (!principal) return false;
  if (principal.role === 'admin') return true;
  if (resourceOwnerId && principal.uid === resourceOwnerId) return true;
  if (
    resourceOwnerEmail &&
    principal.email &&
    principal.email.toLowerCase() === resourceOwnerEmail.toLowerCase()
  ) {
    return true;
  }
  return false;
}
