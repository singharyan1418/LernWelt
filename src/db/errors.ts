/**
 * Sanitized PostgreSQL / Drizzle error classification helper.
 * Maps low-level database error codes to safe HTTP statuses and user-facing messages
 * while never exposing SQL queries, hostnames, credentials, or stack traces.
 */

export interface ClassifiedDbError {
  status: number;
  code: string;
  userMessage: string;
  retryable: boolean;
}

function getPgCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const e = err as Record<string, any>;
  return (
    (typeof e.code === 'string' && e.code) ||
    (typeof e.cause?.code === 'string' && e.cause.code) ||
    undefined
  );
}

export function classifyDbError(err: unknown): ClassifiedDbError {
  const code = getPgCode(err);

  switch (code) {
    case '23505':
      return {
        status: 409,
        code: 'DUPLICATE_RECORD',
        userMessage: 'A record with this unique identifier already exists.',
        retryable: false,
      };
    case '23503':
      return {
        status: 400,
        code: 'INVALID_REFERENCE',
        userMessage: 'The referenced resource does not exist.',
        retryable: false,
      };
    case '23502':
      return {
        status: 400,
        code: 'MISSING_REQUIRED_FIELD',
        userMessage: 'A required field is missing.',
        retryable: false,
      };
    case '22P02':
      return {
        status: 400,
        code: 'INVALID_INPUT_SYNTAX',
        userMessage: 'Invalid input format provided.',
        retryable: false,
      };
    case '57014':
      return {
        status: 504,
        code: 'QUERY_TIMEOUT',
        userMessage: 'The database request timed out. Please try again.',
        retryable: true,
      };
    case '53300':
    case '08001':
    case '08006':
    case 'ECONNREFUSED':
    case 'ETIMEDOUT':
      return {
        status: 503,
        code: 'DB_UNAVAILABLE',
        userMessage: 'Database service is temporarily unavailable. Please try again shortly.',
        retryable: true,
      };
    case '40P01':
    case '40001':
      return {
        status: 409,
        code: 'TX_CONFLICT',
        userMessage: 'A concurrent update conflicted with your request. Please retry.',
        retryable: true,
      };
    default:
      return {
        status: 500,
        code: 'DB_ERROR',
        userMessage: 'An unexpected database error occurred.',
        retryable: false,
      };
  }
}

export function isTransientDbError(err: unknown): boolean {
  return classifyDbError(err).retryable;
}

/**
 * Executes a short database operation with bounded retry on transient errors.
 * Never creates tight reconnect loops — capped at 2 retries with small backoff.
 */
export async function withDbRetry<T>(
  operation: () => Promise<T>,
  maxAttempts: number = 2
): Promise<T> {
  let lastError: unknown;
  const attempts = Math.min(Math.max(1, maxAttempts), 3);
  for (let i = 0; i < attempts; i++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (!isTransientDbError(err) || i === attempts - 1) {
        throw err;
      }
      const delayMs = 150 * Math.pow(2, i) + Math.floor(Math.random() * 50);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError;
}
