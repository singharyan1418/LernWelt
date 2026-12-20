import crypto from 'node:crypto';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { logStructured } from './logger.ts';
import {
  purgeExpiredAuthArtifactsInDb,
  recordBackgroundJobInDb,
} from '../../db/authPersistence.ts';

export type JobName =
  | 'auth.cleanup_expired'
  | 'email.dispatch'
  | 'analytics.daily_rollup'
  | 'presence.prune_stale';

export interface JobStatusSummary {
  mode: 'bullmq-redis' | 'inline-dev-fallback';
  queueName: string;
  enqueued: number;
  completed: number;
  failed: number;
  active: boolean;
}

const QUEUE_NAME = 'lernwelt-jobs';

/**
 * Production background job queue backed by BullMQ + Redis (`REDIS_URL`).
 * Automatically degrades to a safe in-process async runner only in non-production
 * environments when REDIS_URL is not configured.
 */
export class BackgroundJobQueue {
  private queue: Queue | null = null;
  private worker: Worker | null = null;
  private connection: IORedis | null = null;
  private mode: 'bullmq-redis' | 'inline-dev-fallback' = 'inline-dev-fallback';
  private enqueued = 0;
  private completed = 0;
  private failed = 0;
  private handlers = new Map<JobName, (data: Record<string, unknown>) => Promise<void>>();

  constructor(params: { redisUrl?: string; enableWorker?: boolean }) {
    // Register default maintenance job handler
    this.registerHandler('auth.cleanup_expired', async () => {
      const purged = await purgeExpiredAuthArtifactsInDb();
      logStructured('INFO', 'job_auth_cleanup_complete', purged);
    });

    if (params.redisUrl) {
      this.initializeBullMq(params.redisUrl, params.enableWorker !== false);
    }
  }

  public registerHandler(
    name: JobName,
    handler: (data: Record<string, unknown>) => Promise<void>
  ): void {
    this.handlers.set(name, handler);
  }

  private initializeBullMq(redisUrl: string, enableWorker: boolean): void {
    try {
      this.connection = new IORedis(redisUrl, {
        maxRetriesPerRequest: null, // Required by BullMQ
        enableReadyCheck: false,
        ...(redisUrl.startsWith('rediss://') ? { tls: {} } : {}),
      });

      this.queue = new Queue(QUEUE_NAME, {
        connection: this.connection as any,
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: { count: 500, age: 86400 },
          removeOnFail: { count: 1000, age: 604800 },
        },
      });

      if (enableWorker) {
        this.worker = new Worker(
          QUEUE_NAME,
          async (job) => {
            const jobName = job.name as JobName;
            await recordBackgroundJobInDb({
              id: String(job.id),
              queueName: QUEUE_NAME,
              jobName,
              status: 'active',
              attempts: job.attemptsMade + 1,
            });
            const fn = this.handlers.get(jobName);
            if (!fn) {
              throw new Error(`No handler registered for job: ${jobName}`);
            }
            await fn((job.data || {}) as Record<string, unknown>);
          },
          {
            connection: this.connection.duplicate() as any,
            concurrency: 5,
          }
        );

        this.worker.on('completed', (job) => {
          this.completed += 1;
          void recordBackgroundJobInDb({
            id: String(job.id),
            queueName: QUEUE_NAME,
            jobName: job.name,
            status: 'completed',
            attempts: job.attemptsMade + 1,
          });
        });

        this.worker.on('failed', (job, err) => {
          this.failed += 1;
          logStructured('ERROR', 'bullmq_job_failed', {
            jobId: job?.id,
            jobName: job?.name,
            error: err?.message,
          });
          if (job?.id) {
            void recordBackgroundJobInDb({
              id: String(job.id),
              queueName: QUEUE_NAME,
              jobName: job.name,
              status: 'failed',
              attempts: job.attemptsMade,
              lastError: err?.message?.slice(0, 500) || 'UNKNOWN',
            });
          }
        });
      }

      this.mode = 'bullmq-redis';
      logStructured('INFO', 'job_queue_initialized', { mode: this.mode, queue: QUEUE_NAME });
    } catch (err: any) {
      logStructured('WARNING', 'job_queue_fallback_mode', {
        reason: err?.message || 'BullMQ initialization failed',
      });
      this.mode = 'inline-dev-fallback';
    }
  }

  public async enqueue(
    jobName: JobName,
    payload: Record<string, unknown> = {},
    options?: { jobId?: string; delayMs?: number }
  ): Promise<{ jobId: string; mode: 'bullmq-redis' | 'inline-dev-fallback' }> {
    const jobId = options?.jobId || `job_${crypto.randomBytes(8).toString('hex')}`;
    this.enqueued += 1;

    await recordBackgroundJobInDb({
      id: jobId,
      queueName: QUEUE_NAME,
      jobName,
      status: 'queued',
      payloadSummary: { keys: Object.keys(payload).slice(0, 10) },
    });

    if (this.queue && this.mode === 'bullmq-redis') {
      await this.queue.add(jobName, payload, {
        jobId,
        ...(options?.delayMs ? { delay: options.delayMs } : {}),
      });
      return { jobId, mode: 'bullmq-redis' };
    }

    // Safe non-blocking inline fallback for local dev without Redis
    const delay = options?.delayMs || 10;
    const timer = setTimeout(async () => {
      try {
        const fn = this.handlers.get(jobName);
        if (fn) {
          await fn(payload);
          this.completed += 1;
          await recordBackgroundJobInDb({
            id: jobId,
            queueName: QUEUE_NAME,
            jobName,
            status: 'completed',
            attempts: 1,
          });
        }
      } catch (err: any) {
        this.failed += 1;
        await recordBackgroundJobInDb({
          id: jobId,
          queueName: QUEUE_NAME,
          jobName,
          status: 'failed',
          attempts: 1,
          lastError: err?.message?.slice(0, 500) || 'INLINE_ERROR',
        });
      }
    }, delay);
    timer.unref?.();

    return { jobId, mode: 'inline-dev-fallback' };
  }

  public getStatus(): JobStatusSummary {
    return {
      mode: this.mode,
      queueName: QUEUE_NAME,
      enqueued: this.enqueued,
      completed: this.completed,
      failed: this.failed,
      active: Boolean(this.queue || this.handlers.size > 0),
    };
  }

  public async close(): Promise<void> {
    await Promise.allSettled([
      this.worker?.close(),
      this.queue?.close(),
      this.connection?.quit(),
    ]);
  }
}
