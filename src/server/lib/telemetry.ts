import type { NextFunction, Request, Response } from 'express';

/**
 * Lightweight Cloud Monitoring / Prometheus metrics collector +
 * Google Cloud Error Reporting structured event formatter.
 */

const LATENCY_BUCKETS_MS = [25, 50, 100, 250, 500, 1000, 2500, 5000];

let httpRequestsTotal = 0;
let httpErrors4xxTotal = 0;
let httpErrors5xxTotal = 0;
let httpLatencySumMs = 0;
const httpLatencyBuckets = new Array<number>(LATENCY_BUCKETS_MS.length).fill(0);
let aiRequestsTotal = 0;
let aiBudgetBlockedTotal = 0;
let aiEstimatedMicroUsdTotal = 0;

export function recordHttpMetric(statusCode: number, latencyMs: number): void {
  httpRequestsTotal += 1;
  httpLatencySumMs += Math.max(0, latencyMs);
  if (statusCode >= 500) httpErrors5xxTotal += 1;
  else if (statusCode >= 400) httpErrors4xxTotal += 1;
  for (let i = 0; i < LATENCY_BUCKETS_MS.length; i++) {
    if (latencyMs <= LATENCY_BUCKETS_MS[i]) {
      httpLatencyBuckets[i] += 1;
    }
  }
}

export function recordAiCostMetric(estimatedMicroUsd: number, blockedByBudget: boolean = false): void {
  if (blockedByBudget) {
    aiBudgetBlockedTotal += 1;
    return;
  }
  aiRequestsTotal += 1;
  aiEstimatedMicroUsdTotal += Math.max(0, Math.floor(estimatedMicroUsd));
}

export function metricsCollectionMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!req.path.startsWith('/api/')) return next();
  const start = Date.now();
  res.on('finish', () => {
    recordHttpMetric(res.statusCode, Date.now() - start);
  });
  return next();
}

/**
 * Emits a Google Cloud Error Reporting compatible JSON event (picked up automatically on Cloud Run).
 */
export function reportCloudError(params: {
  err: unknown;
  service?: string;
  context?: Record<string, unknown>;
}): void {
  const errObj = params.err instanceof Error ? params.err : new Error(String(params.err));
  console.error(
    JSON.stringify({
      severity: 'ERROR',
      '@type': 'type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent',
      serviceContext: {
        service: params.service || 'lernwelt-api',
        version: process.env.K_REVISION || 'dev',
      },
      message: errObj.stack || errObj.message,
      timestamp: new Date().toISOString(),
      ...(params.context ? { context: params.context } : {}),
    })
  );
}

/**
 * Renders Prometheus-format metrics compatible with Google Cloud Managed Service for Prometheus.
 */
export function formatPrometheusMetrics(snapshot: {
  connectedSockets: number;
  activeRooms: number;
  activeUsers: number;
  dbPoolTotal: number;
  dbPoolIdle: number;
  dbPoolWaiting: number;
  dbSlowQueries: number;
  dbQueriesTotal: number;
  redisHealthy: boolean;
  jobsEnqueued: number;
  jobsCompleted: number;
  jobsFailed: number;
}): string {
  const mem = process.memoryUsage();
  const lines: string[] = [
    '# HELP lernwelt_http_requests_total Total API HTTP requests',
    '# TYPE lernwelt_http_requests_total counter',
    `lernwelt_http_requests_total ${httpRequestsTotal}`,
    '# HELP lernwelt_http_errors_4xx_total Total HTTP 4xx responses',
    '# TYPE lernwelt_http_errors_4xx_total counter',
    `lernwelt_http_errors_4xx_total ${httpErrors4xxTotal}`,
    '# HELP lernwelt_http_errors_5xx_total Total HTTP 5xx responses',
    '# TYPE lernwelt_http_errors_5xx_total counter',
    `lernwelt_http_errors_5xx_total ${httpErrors5xxTotal}`,
    '# HELP lernwelt_http_request_duration_ms_sum Sum of HTTP request durations in ms',
    '# TYPE lernwelt_http_request_duration_ms_sum counter',
    `lernwelt_http_request_duration_ms_sum ${httpLatencySumMs}`,
    '# HELP lernwelt_http_request_duration_ms_bucket HTTP request latency histogram',
    '# TYPE lernwelt_http_request_duration_ms_bucket histogram',
  ];

  for (let i = 0; i < LATENCY_BUCKETS_MS.length; i++) {
    lines.push(
      `lernwelt_http_request_duration_ms_bucket{le="${LATENCY_BUCKETS_MS[i]}"} ${httpLatencyBuckets[i]}`
    );
  }
  lines.push(`lernwelt_http_request_duration_ms_bucket{le="+Inf"} ${httpRequestsTotal}`);

  lines.push(
    '# HELP lernwelt_ws_connected_sockets Current open WebSocket connections',
    '# TYPE lernwelt_ws_connected_sockets gauge',
    `lernwelt_ws_connected_sockets ${snapshot.connectedSockets}`,
    `lernwelt_active_rooms ${snapshot.activeRooms}`,
    `lernwelt_active_users ${snapshot.activeUsers}`,
    `lernwelt_db_pool_total ${snapshot.dbPoolTotal}`,
    `lernwelt_db_pool_idle ${snapshot.dbPoolIdle}`,
    `lernwelt_db_pool_waiting ${snapshot.dbPoolWaiting}`,
    `lernwelt_db_queries_total ${snapshot.dbQueriesTotal}`,
    `lernwelt_db_slow_queries_total ${snapshot.dbSlowQueries}`,
    `lernwelt_redis_healthy ${snapshot.redisHealthy ? 1 : 0}`,
    `lernwelt_jobs_enqueued_total ${snapshot.jobsEnqueued}`,
    `lernwelt_jobs_completed_total ${snapshot.jobsCompleted}`,
    `lernwelt_jobs_failed_total ${snapshot.jobsFailed}`,
    `lernwelt_ai_requests_total ${aiRequestsTotal}`,
    `lernwelt_ai_budget_blocked_total ${aiBudgetBlockedTotal}`,
    `lernwelt_ai_estimated_micro_usd_total ${aiEstimatedMicroUsdTotal}`,
    `lernwelt_process_rss_bytes ${mem.rss}`,
    `lernwelt_process_heap_used_bytes ${mem.heapUsed}`,
    `lernwelt_process_uptime_seconds ${Math.floor(process.uptime())}`
  );

  return lines.join('\n') + '\n';
}
