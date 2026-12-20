import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export type LogSeverity = 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR';

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|authorization|cookie|api[-_]?key|credential|cardnumber|cvv|otp|email/i;

function redactValue(key: string, value: unknown): unknown {
  if (SENSITIVE_KEY_PATTERN.test(key)) {
    if (typeof value === 'string' && value.length > 0) return '[REDACTED]';
    if (value !== null && value !== undefined) return '[REDACTED]';
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) =>
      item && typeof item === 'object' ? redactObject(item as Record<string, unknown>) : item
    );
  }
  if (value && typeof value === 'object') {
    return redactObject(value as Record<string, unknown>);
  }
  return value;
}

export function redactObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = redactValue(k, v);
  }
  return out;
}

export function logStructured(
  severity: LogSeverity,
  message: string,
  fields?: Record<string, unknown>
): void {
  const payload = {
    severity,
    timestamp: new Date().toISOString(),
    message,
    ...(fields ? redactObject(fields) : {}),
  };

  const line = JSON.stringify(payload);
  if (severity === 'ERROR') {
    console.error(line);
  } else if (severity === 'WARNING') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export interface TracedRequest extends Request {
  requestId?: string;
}

/**
 * Attaches an X-Request-Id (reusing Cloud Run trace context when present)
 * and emits structured request completion logs without leaking query tokens/PII.
 */
export function requestTracingMiddleware(
  req: TracedRequest,
  res: Response,
  next: NextFunction
): void {
  const incomingId =
    (typeof req.headers['x-request-id'] === 'string' && req.headers['x-request-id'].slice(0, 80)) ||
    (typeof req.headers['x-cloud-trace-context'] === 'string' &&
      req.headers['x-cloud-trace-context'].split('/')[0].slice(0, 64)) ||
    crypto.randomUUID();

  req.requestId = incomingId;
  res.setHeader('X-Request-Id', incomingId);

  const startedAt = Date.now();
  res.on('finish', () => {
    // Only log API traffic & failures to keep logs high-signal on Cloud Run
    const isApi = req.path.startsWith('/api/');
    const isHealthNoise = req.path === '/api/health/live' && res.statusCode < 400;
    if (!isApi || isHealthNoise) return;

    const latencyMs = Date.now() - startedAt;
    const severity: LogSeverity =
      res.statusCode >= 500 ? 'ERROR' : res.statusCode >= 400 ? 'WARNING' : 'INFO';

    logStructured(severity, 'http_request', {
      requestId: incomingId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      latencyMs,
    });
  });

  next();
}
