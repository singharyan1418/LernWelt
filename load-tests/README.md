# LernWelt Staging Load Tests

> **Note:** No 1k/5k/10k load test has been executed against production or this local container. Run these scripts ONLY in an isolated staging environment provisioned with Cloud Run, Cloud SQL, and Managed Redis.

## Prerequisites
Install [k6](https://k6.io/docs/get-started/installation/).

## Profiles
- **1k concurrent users**:
  ```bash
  k6 run -e BASE_URL=https://YOUR_STAGING_URL -e PROFILE=1k load-tests/k6-lernwelt.js
  ```
- **5k concurrent users**:
  ```bash
  k6 run -e BASE_URL=https://YOUR_STAGING_URL -e PROFILE=5k load-tests/k6-lernwelt.js
  ```
- **10k concurrent users**:
  ```bash
  k6 run -e BASE_URL=https://YOUR_STAGING_URL -e PROFILE=10k load-tests/k6-lernwelt.js
  ```

## Target Thresholds (Staging Acceptance Criteria)
- HTTP error rate: `< 2%` (excluding deliberate 429 rate-limit tests)
- p95 API latency: `< 500ms`
- p99 API latency: `< 1200ms`
- WebSocket handshake success: `> 99%`
- Cloud SQL `waitingCount`: `0` sustained during peak plateau
