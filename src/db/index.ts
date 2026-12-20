import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function parsePositiveInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(num)));
}

export const isDatabaseConfigured = (): boolean => {
  return Boolean(
    process.env.SQL_HOST &&
    process.env.SQL_USER &&
    process.env.SQL_DB_NAME
  );
};

// Lightweight query performance & slow-query counters
let totalQueriesExecuted = 0;
let slowQueriesCount = 0;
let failedQueriesCount = 0;
let maxQueryDurationMs = 0;
const SLOW_QUERY_THRESHOLD_MS = parsePositiveInt(process.env.SQL_SLOW_QUERY_MS, 500, 50, 10000);

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    const maxConnections = parsePositiveInt(process.env.SQL_POOL_MAX, 10, 1, 50);
    const minConnections = parsePositiveInt(process.env.SQL_POOL_MIN, 0, 0, maxConnections);
    const idleTimeoutMillis = parsePositiveInt(process.env.SQL_IDLE_TIMEOUT_MS, 30000, 1000, 300000);
    const connectionTimeoutMillis = parsePositiveInt(process.env.SQL_CONNECTION_TIMEOUT_MS, 15000, 1000, 60000);
    const statementTimeoutMs = parsePositiveInt(process.env.SQL_STATEMENT_TIMEOUT_MS, 10000, 1000, 60000);
    const queryTimeoutMs = parsePositiveInt(process.env.SQL_QUERY_TIMEOUT_MS, 12000, 1000, 65000);

    // Cloud SQL discrete configuration (never DATABASE_URL; no eager startup probe).
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: maxConnections,
      min: minConnections,
      idleTimeoutMillis,
      connectionTimeoutMillis,
      statement_timeout: statementTimeoutMs,
      query_timeout: queryTimeoutMs,
      allowExitOnIdle: true,
      application_name: process.env.SQL_APP_NAME || 'lernwelt-server',
    });

    global._postgresPool.on('error', (err) => {
      console.error(
        JSON.stringify({
          severity: 'ERROR',
          component: 'postgres-pool',
          message: 'Unexpected error on idle PostgreSQL client',
          code: (err as any)?.code || 'UNKNOWN',
        })
      );
    });

    // Warn when clients are waiting for connections (saturation signal)
    global._postgresPool.on('acquire', () => {
      const p = global._postgresPool;
      if (p && p.waitingCount > 0) {
        console.warn(
          JSON.stringify({
            severity: 'WARNING',
            component: 'postgres-pool',
            message: 'Pool connection contention detected',
            totalCount: p.totalCount,
            idleCount: p.idleCount,
            waitingCount: p.waitingCount,
          })
        );
      }
    });
  }
  return global._postgresPool;
};

export const pool = createPool();

// Instrument drizzle queries via lightweight logger hook (zero SQL parameter leakage)
export const db = drizzle(pool, {
  schema,
  logger: {
    logQuery(query) {
      totalQueriesExecuted += 1;
      if (query.length > 0 && process.env.SQL_LOG_QUERIES === 'true') {
        console.log(
          JSON.stringify({
            severity: 'DEBUG',
            component: 'postgres-query',
            statementType: query.trim().split(/\s+/)[0]?.toUpperCase() || 'QUERY',
          })
        );
      }
    },
  },
});

export interface PoolMetrics {
  totalCount: number;
  idleCount: number;
  waitingCount: number;
  configured: boolean;
  totalQueriesExecuted: number;
  slowQueriesCount: number;
  failedQueriesCount: number;
  maxQueryDurationMs: number;
}

export function getPoolMetrics(): PoolMetrics {
  return {
    totalCount: pool.totalCount,
    idleCount: pool.idleCount,
    waitingCount: pool.waitingCount,
    configured: isDatabaseConfigured(),
    totalQueriesExecuted,
    slowQueriesCount,
    failedQueriesCount,
    maxQueryDurationMs,
  };
}

/**
 * Wraps any DB call with latency tracking and slow-query alerting (without logging bound parameters).
 */
export async function trackDbQuery<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    const result = await fn();
    const duration = Date.now() - start;
    if (duration > maxQueryDurationMs) maxQueryDurationMs = duration;
    if (duration >= SLOW_QUERY_THRESHOLD_MS) {
      slowQueriesCount += 1;
      console.warn(
        JSON.stringify({
          severity: 'WARNING',
          component: 'postgres-slow-query',
          label,
          durationMs: duration,
          thresholdMs: SLOW_QUERY_THRESHOLD_MS,
        })
      );
    }
    return result;
  } catch (err: any) {
    failedQueriesCount += 1;
    throw err;
  }
}

/**
 * Bounded readiness probe invoked ONLY by /api/health/ready (never at startup).
 */
export async function checkDatabaseReadiness(timeoutMs: number = 3000): Promise<{
  ok: boolean;
  latencyMs: number;
  error?: string;
}> {
  if (!isDatabaseConfigured()) {
    return { ok: false, latencyMs: 0, error: 'Database environment variables are not configured' };
  }
  const start = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Database readiness probe timed out')), timeoutMs);
      }),
    ]);
    const latencyMs = Date.now() - start;
    if (latencyMs > maxQueryDurationMs) maxQueryDurationMs = latencyMs;
    return { ok: true, latencyMs };
  } catch (err: any) {
    failedQueriesCount += 1;
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err?.code ? `PG_${err.code}` : 'DB_PROBE_FAILED',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Graceful pool shutdown for Cloud Run SIGTERM / SIGINT lifecycle.
 */
export async function closeDatabasePool(): Promise<void> {
  if (global._postgresPool) {
    const activePool = global._postgresPool;
    global._postgresPool = undefined;
    try {
      await activePool.end();
    } catch (err: any) {
      console.error(
        JSON.stringify({
          severity: 'ERROR',
          component: 'postgres-pool',
          message: 'Error closing PostgreSQL pool during shutdown',
          code: err?.code || 'UNKNOWN',
        })
      );
    }
  }
}
