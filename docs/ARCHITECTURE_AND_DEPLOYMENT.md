# LernWelt Backend Architecture, Scaling, Backup & Disaster Recovery

## 1. Architecture Summary (Zero UI Changes)
LernWelt preserves 100% of the existing frontend UI, user flows, and API contracts while upgrading the backend engine:

- **API & WebSocket Server**: Node.js + Express (`src/server/server.ts`) with structured Cloud Logging JSON (`src/server/lib/logger.ts`), `X-Request-Id` / Cloud Trace correlation, iframe-safe Helmet headers, explicit CORS allowlist, route-scoped body limits (`1mb` default, `15mb` on `/api/auth/update-profile` and `/api/ai/pronunciation`), distributed-ready rate limiting, centralized error handling, and graceful `SIGTERM`/`SIGINT` shutdown.
- **Database Layer (Cloud SQL PostgreSQL + Drizzle ORM)**: Tuned connection pool (`src/db/index.ts`) using discrete `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` parameters, timeouts, pool metrics, sanitized error mapping (`src/db/errors.ts`), and 24 normalized, indexed, FK-constrained tables (`src/db/schema.ts`).
- **Authentication**: Firebase Admin ID token verification (`src/lib/firebase-admin.ts` using static JSON import) + unified optional principal resolver (`src/middleware/auth.ts`) maintaining backward compatibility with existing LernWelt `sess_*` session tokens.
- **Real-Time Scalability**: `RealtimeBroker` (`src/server/lib/realtimeBroker.ts`) coordinates `room_broadcast`, `direct_peer`, and `global_broadcast` events over optional Redis Pub/Sub (`REDIS_URL`), with `isAlive`/`pong` dead-socket reaping, per-socket rate limiting, `clientMessageId` deduplication, `message-ack` confirmations, and `/api/webrtc/ice-servers` STUN/TURN discovery.
- **AI Gateway**: `AiGatewayService` (`src/server/lib/aiGateway.ts`) wraps Gemini calls with SHA-256 response caching (Redis-backed with memory fallback), bounded timeout + exponential backoff/jitter retry, and non-blocking usage logging to `ai_learning_history`.
- **Storage Abstraction**: `ObjectStorageService` (`src/server/lib/storage.ts`) enforces MIME + magic-byte validation, 5 MB avatar caps, path-traversal prevention, safe object key generation, and GCS upload policy metadata (ready for `GCS_BUCKET`).
- **Subscriptions & Payments**: Provider-independent engine (`src/server/lib/payments.ts`) enforcing server-authoritative pricing (₹999 default / ₹1 for `teacher_de_hannah`), idempotency keys, transactional PostgreSQL recording (`payment_transactions` + `subscriptions`), HMAC-SHA256 webhook verification (fails closed when `PAYMENT_WEBHOOK_SECRET` is unset), and **zero raw card storage**.

## 2. Database Tables (24 Tables in `public`)
| Domain | Tables |
|---|---|
| Users & Auth | `users`, `user_language_preferences`, `learner_accounts`, `user_verifications` |
| Social & Chat | `friendships`, `conversations`, `conversation_participants`, `messages` |
| Rooms & Calls | `rooms`, `room_memberships`, `user_presence`, `call_sessions` |
| Learning & AI | `learning_activities`, `study_tasks`, `ai_learning_history`, `drill_history_entries` |
| Billing & Teachers | `subscription_plans`, `subscriptions`, `payment_transactions`, `teacher_access_passes`, `teacher_applications`, `teacher_bookings` |
| Safety & Ops | `notifications`, `moderation_reports` |

### Migrating Legacy Local JSON Files
Legacy `.data/*.json` files can be imported idempotently into PostgreSQL:
```bash
npx tsx src/db/migrateLocalData.ts
```

## 3. External Services Requiring Manual Setup for Full Production Scale
These integrations are architected and wired to gracefully degrade until provisioned:
1. **Google Cloud Memorystore (Redis)**: Provision Redis in the same GCP region/VPC as Cloud Run and set `REDIS_URL` via Secret Manager (`rediss://...`) to enable cross-instance WebSocket fan-out, shared AI caching, and global distributed rate limiting.
2. **Google Cloud Storage (GCS)**: Create a private or CDN-fronted bucket, attach Storage Object Admin / Sign Blob IAM to the Cloud Run service account, and set `GCS_BUCKET` (and optional `GCS_PUBLIC_BASE_URL`).
3. **STUN/TURN Relay (e.g., coturn / Twilio NTS / Cloudflare Calls)**: Provision a TURN server for strict NAT/corporate firewall calls and configure `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`.
4. **Payment Gateway (Razorpay / Stripe)**: Configure merchant account, server-side checkout creation, and set `PAYMENT_PROVIDER` + `PAYMENT_WEBHOOK_SECRET` so `/api/webhooks/payments` verifies signed callbacks.
5. **Email Relay (Resend / Gmail API)**: Set `RESEND_API_KEY` and verified sender `OTP_FROM_EMAIL` for reliable OTP and teacher application emails.

## 4. Cloud Run Scaling Profiles
See `cloudrun.service.yaml`:
- **Low Traffic**: `minScale=0`, `maxScale=3`, `concurrency=80`, `1 vCPU / 512 MiB`
- **Medium Traffic**: `minScale=1`, `maxScale=15`, `concurrency=80`, `2 vCPU / 1 GiB`
- **High Traffic (with Redis + PgBouncer/Cloud SQL pooling)**: `minScale=2`, `maxScale=50`, `concurrency=100`, `2 vCPU / 2 GiB`, `sessionAffinity=true`, `cpu-throttling=false`, `timeoutSeconds=3600`

## 5. Backup, Point-in-Time Recovery (PITR) & Disaster Recovery
- **Automated Daily Backups**: Enable Cloud SQL automated daily backups with **30-day retention** and cross-region backup location.
- **Point-in-Time Recovery (PITR)**: Enable Write-Ahead Log (WAL) archiving with **7-day transaction log retention** for minute-level recovery.
- **Logical Export (Pre-Migration)**:
  ```bash
  gcloud sql export sql INSTANCE_NAME gs://BACKUP_BUCKET/lernwelt-$(date +%Y%m%d).sql.gz --database=lernwelt
  ```
- **Recovery Targets (Recommended)**:
  - **RPO**: ≤ 5 minutes (with PITR enabled).
  - **RTO**: ≤ 30 minutes (restore clone -> update Cloud Run `SQL_HOST` -> verify `/api/health/ready`).
- **Restore Drill Procedure**:
  1. Restore latest snapshot/PITR to a **new** isolated Cloud SQL instance (`gcloud sql instances clone` or `gcloud sql backups restore`).
  2. Verify row counts across `users`, `learner_accounts`, `payment_transactions`, `subscriptions`, `teacher_access_passes`, and `messages`.
  3. Point staging Cloud Run service to the cloned instance and verify `/api/health/ready` returns `200`.
  4. Document drill date and duration quarterly.

## 6. Security Checklist
- Zero secrets committed in source; use GCP Secret Manager for `SQL_PASSWORD`, `GEMINI_API_KEY`, `REDIS_URL`, `PAYMENT_WEBHOOK_SECRET`, `TURN_CREDENTIAL`, `RESEND_API_KEY`.
- Never run `npx drizzle-kit push --force` against production without a pre-migration backup snapshot.
- Restrict Cloud SQL network access via Private IP or Cloud SQL Auth Proxy; never allow `0.0.0.0/0`.
- Monitor `/api/health/ready`, Cloud Run 4xx/5xx ratios, `pg.Pool.waitingCount`, Redis reconnect events, and Gemini 429/503 rates.
