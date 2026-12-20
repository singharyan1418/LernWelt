# LernWelt Backend Architecture, Scaling, Backup & Disaster Recovery

## 1. Architecture Summary (Zero UI Changes)
LernWelt preserves 100% of the existing frontend UI, user flows, and API contracts while upgrading the backend engine:

- **API & WebSocket Server**: Node.js + Express (`src/server/server.ts`) with structured Cloud Logging JSON (`src/server/lib/logger.ts`), `X-Request-Id` / Cloud Trace correlation, Prometheus `/api/metrics` (Bearer-protected via `METRICS_TOKEN`), Google Cloud Error Reporting structured events (`src/server/lib/telemetry.ts`), CDN-friendly `Cache-Control` headers (`dist/assets/*` immutable 1y, media 1h, HTML revalidated), iframe-safe Helmet headers, explicit CORS allowlist, route-scoped body limits (`1mb` default, `15mb` on `/api/auth/update-profile`, `/api/ai/pronunciation`, and `/api/storage/upload`), distributed rate limiting, centralized error handling, and graceful `SIGTERM`/`SIGINT` shutdown.
- **Database Layer (Cloud SQL PostgreSQL + Drizzle ORM)**: Tuned connection pool (`src/db/index.ts`) using discrete `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` parameters, slow-query monitoring (`SQL_SLOW_QUERY_MS`), pool contention warnings, timeouts, sanitized error mapping (`src/db/errors.ts`), and **29 normalized, indexed, FK-constrained tables** (`src/db/schema.ts`).
- **Authentication & Shared Sessions**: Firebase Admin ID token verification (`src/lib/firebase-admin.ts`) + unified principal resolver (`src/middleware/auth.ts`) + PostgreSQL shared sessions (`auth_sessions`, SHA-256 hashed tokens) & shared expiring OTP challenges (`otp_challenges`, HMAC-SHA256 hashed with `OTP_HASH_PEPPER`) via `src/db/authPersistence.ts`. Demo account auto-seeding and local `.data/*.json` writes are strictly disabled when `NODE_ENV=production`.
- **Real-Time Scalability & Background Jobs**: `RealtimeBroker` (`src/server/lib/realtimeBroker.ts`) coordinates `room_broadcast`, `direct_peer`, `global_broadcast`, distributed signal queues (`lw:sig:*`), and shared presence (`lernwelt:presence:online:v1`) over Redis (`REDIS_URL`). In production, missing/disconnected Redis makes `/api/health/ready` fail closed with HTTP `503`. Background jobs use BullMQ + Redis (`src/server/lib/jobQueue.ts`) with exponential retries and DB audit ledger (`background_jobs`). WebRTC `/api/webrtc/ice-servers` supports ephemeral HMAC-SHA1 coturn credentials when `TURN_SHARED_SECRET` is configured.
- **AI Gateway & Cost Controls**: `AiGatewayService` (`src/server/lib/aiGateway.ts`) wraps Gemini calls with SHA-256 response caching, distributed daily per-user (`AI_USER_DAILY_LIMIT`) and global (`AI_GLOBAL_DAILY_LIMIT`) request caps, micro-USD cost estimation rolled up to `ai_usage_daily`, timeout + exponential backoff/jitter retry, and non-blocking usage logging.
- **Cloud Storage (`@google-cloud/storage`)**: `ObjectStorageService` (`src/server/lib/storage.ts`) implements authenticated direct upload (`POST /api/storage/upload`), signed upload URL issuance (`POST /api/storage/signed-upload-url`), owner/public V4 signed download URLs (`GET /api/storage/files/:fileId`), and deletion (`DELETE /api/storage/files/:fileId`), backed by the `stored_files` metadata table and magic-byte image validation.
- **Subscriptions & Payments**: Provider-independent engine (`src/server/lib/payments.ts`) enforcing server-authoritative pricing (₹999 default / ₹1 for `teacher_de_hannah`), idempotency keys, transactional PostgreSQL recording (`payment_transactions` + `subscriptions`), HMAC-SHA256 webhook verification (fails closed when `PAYMENT_WEBHOOK_SECRET` is unset), and **zero raw card storage**.

## 2. Database Tables (29 Tables in `public`)
| Domain | Tables |
|---|---|
| Users & Auth | `users`, `user_language_preferences`, `learner_accounts`, `user_verifications`, `auth_sessions`, `otp_challenges` |
| Social & Chat | `friendships`, `conversations`, `conversation_participants`, `messages` |
| Rooms & Calls | `rooms`, `room_memberships`, `user_presence`, `call_sessions` |
| Learning & AI | `learning_activities`, `study_tasks`, `ai_learning_history`, `ai_usage_daily`, `drill_history_entries` |
| Billing & Teachers | `subscription_plans`, `subscriptions`, `payment_transactions`, `teacher_access_passes`, `teacher_applications`, `teacher_bookings` |
| Storage, Jobs & Safety | `stored_files`, `background_jobs`, `notifications`, `moderation_reports` |

### Migrating Legacy Local JSON Files
Legacy `.data/*.json` files can be imported idempotently into PostgreSQL:
```bash
npx tsx src/db/migrateLocalData.ts
```

## 3. External Services Requiring Manual Setup for Full Production Scale
1. **Google Cloud Memorystore (Redis)**: Provision Redis in the same GCP region/VPC as Cloud Run and set `REDIS_URL` via Secret Manager (`rediss://...`). Production readiness fails with HTTP `503` if Redis is unavailable (unless explicitly overridden with `ALLOW_MEMORY_REDIS_IN_PROD=true` for single-instance staging).
2. **Google Cloud Storage (GCS) + Cloud CDN**: Create a bucket, attach Storage Object Admin / Sign Blob IAM to the Cloud Run service account, and set `GCS_BUCKET`, optional `CDN_BASE_URL`, and `GCS_PUBLIC_BASE_URL`.
3. **STUN/TURN Relay (e.g., coturn / Twilio NTS / Cloudflare Calls)**: Provision a TURN server and configure `TURN_URLS` + `TURN_SHARED_SECRET` (preferred ephemeral HMAC-SHA1 mode) or static `TURN_USERNAME`/`TURN_CREDENTIAL`.
4. **Payment Gateway (Razorpay / Stripe)**: Configure merchant account, server-side checkout creation, and set `PAYMENT_PROVIDER` + `PAYMENT_WEBHOOK_SECRET`.
5. **Email Relay (Resend / Gmail API)**: Set `RESEND_API_KEY` and verified sender `OTP_FROM_EMAIL`.
6. **Android Signing Key**: Move any local `android-apk/lernwelt-signing.keystore` out of the repository into Secret Manager / CI secrets and rotate if previously exposed.

## 4. Cloud Run Scaling Profiles
See `cloudrun.service.yaml`:
- **Low Traffic**: `minScale=0`, `maxScale=3`, `concurrency=80`, `1 vCPU / 512 MiB`
- **Medium Traffic**: `minScale=1`, `maxScale=15`, `concurrency=80`, `2 vCPU / 1 GiB`
- **High Traffic (with Redis + Cloud SQL pooling)**: `minScale=2`, `maxScale=50`, `concurrency=100`, `2 vCPU / 2 GiB`, `sessionAffinity=true`, `cpu-throttling=false`, `timeoutSeconds=3600`

## 5. Backup, Point-in-Time Recovery (PITR) & Disaster Recovery
- Helper scripts: `scripts/backup-db.sh` (logical export to GCS) and `scripts/restore-verify.sh` (restore clone & row-count check).
- **Automated Daily Backups**: Enable Cloud SQL automated daily backups with **30-day retention** and cross-region backup location.
- **Point-in-Time Recovery (PITR)**: Enable Write-Ahead Log (WAL) archiving with **7-day transaction log retention**.
- **Recovery Targets (Recommended)**: RPO ≤ 5 minutes, RTO ≤ 30 minutes.

## 6. Security & CI Checklist
- Automated security workflow: `.github/workflows/ci-security.yml` runs TypeScript checks, unit tests, production build, `bun audit`, and keystore/secret commit checks.
- Zero secrets committed in source; use GCP Secret Manager for `SQL_PASSWORD`, `GEMINI_API_KEY`, `REDIS_URL`, `PAYMENT_WEBHOOK_SECRET`, `METRICS_TOKEN`, `TURN_SHARED_SECRET`, `OTP_HASH_PEPPER`, and `RESEND_API_KEY`.
- Never run `npx drizzle-kit push --force` against production without a pre-migration backup snapshot.
- Restrict Cloud SQL network access via Private IP or Cloud SQL Auth Proxy; never allow `0.0.0.0/0`.
- Monitor `/api/health/ready`, `/api/metrics` (with `METRICS_TOKEN`), Cloud Run 4xx/5xx ratios, `lernwelt_db_slow_queries_total`, `lernwelt_ai_budget_blocked_total`, and `lernwelt_redis_healthy`.
