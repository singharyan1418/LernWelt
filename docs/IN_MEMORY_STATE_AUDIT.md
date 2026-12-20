# In-Memory Server State Audit (`src/server/server.ts`)

Every in-memory `Map`/`Set` in the backend has been reviewed and categorized:

| Structure | Purpose | Classification | Multi-Instance Strategy |
|---|---|---|---|
| `roomSockets` | Live TCP/WebSocket handles in a room | Connection-local (required) | Keep local; fan out cross-instance messages via `RealtimeBroker` Redis Pub/Sub |
| `socketUsers` | Socket → peer metadata lookup | Connection-local (required) | Keep local; cleaned on `ws.close` & zombie heartbeat reap |
| `peerSockets` | `peerId` → live WS handle | Connection-local (required) | Keep local; forward remote peers via `RealtimeBroker.publishDirectPeer` |
| `userSockets` | `userId` → live WS handles | Connection-local (required) | Keep local; forward remote users via `RealtimeBroker.publishDirectPeer` |
| `socketAliveMap` | `WeakMap<WebSocket, boolean>` heartbeat tracker | Connection-local (required) | Automatically GC'd on close |
| `signalQueues` | Queued WebRTC SDP/ICE signals for offline peers | Needs shared storage | Dual-backed by `RealtimeBroker.pushSharedSignal` / `drainSharedSignals` (Redis lists with TTL) |
| `activeUsers` | Online user presence list | Needs shared storage | Dual-backed by `RealtimeBroker.setSharedPresence` (Redis hash) + PostgreSQL `user_presence` |
| `roomChatHistory` | Fast read-through cache for room messages | Cache only | Authoritative copy in PostgreSQL `messages`; cold instances hydrate via `listRoomMessagesPaginated` |
| `customRooms` | Fast read-through cache for rooms | Cache only | Authoritative copy in PostgreSQL `rooms`; hydrated on boot |
| `teacherAccessPasses` | Fast read-through cache for monthly passes | Cache only | Authoritative copy in PostgreSQL `teacher_access_passes` + `subscriptions` |
| `teacherApplications` | Fast read-through cache for applications | Cache only | Authoritative copy in PostgreSQL `teacher_applications` |
| `teacherBookings` | Fast read-through cache for bookings | Cache only | Authoritative copy in PostgreSQL `teacher_bookings` |
| `serverDrillHistoryByLang` | Rolling anti-repeat prompt cache | Cache only | Authoritative copy in PostgreSQL `drill_history_entries` |
| `aiAnalysisCache` | Local LRU grammar cache | Cache only | Backed by `AiGatewayService` Redis SHA-256 cache |
| `serverAuth.accountsById` | Learner account cache | Needs persistent storage | Dual-written & hydrated from PostgreSQL `learner_accounts`; local `.data/` disabled in production |
| `serverAuth.activeSessions` | Active `sess_*` bearer tokens | Needs shared storage | Persisted as SHA-256 hashes in PostgreSQL `auth_sessions` |
| `serverAuth.challenges` | Pending 6-digit OTP challenges | Needs shared expiring store | Persisted as HMAC hashes in PostgreSQL `otp_challenges` |
| `customTeachers` | Reserved runtime teacher overrides | Cache only | Teacher publishing disabled via API; read-only static catalog + applications in DB |
| `verifiedMatchmaker` queue | Random Connect matchmaking queue | Single-instance transient | For >1 instance matchmaking, back queue with Redis sorted set + distributed lock (documented follow-up) |
