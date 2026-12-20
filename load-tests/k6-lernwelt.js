import http from 'k6/http';
import { check, sleep } from 'k6';
import ws from 'k6/ws';

/**
 * LernWelt Staging Load Test Suite (k6)
 *
 * IMPORTANT: Run ONLY against a dedicated staging environment, NEVER production
 * without explicit authorization. Adjust BASE_URL and WS_URL before running:
 *
 *   k6 run -e BASE_URL=https://staging.example.com -e PROFILE=1k load-tests/k6-lernwelt.js
 *   k6 run -e BASE_URL=https://staging.example.com -e PROFILE=5k load-tests/k6-lernwelt.js
 *   k6 run -e BASE_URL=https://staging.example.com -e PROFILE=10k load-tests/k6-lernwelt.js
 */

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const WS_URL = (__ENV.WS_URL || BASE_URL.replace(/^http/, 'ws')).replace(/\/+$/, '');
const PROFILE = (__ENV.PROFILE || '1k').toLowerCase();

const STAGE_PROFILES = {
  '1k': [
    { duration: '30s', target: 100 },
    { duration: '1m', target: 500 },
    { duration: '2m', target: 1000 },
    { duration: '30s', target: 0 },
  ],
  '5k': [
    { duration: '1m', target: 500 },
    { duration: '2m', target: 2500 },
    { duration: '3m', target: 5000 },
    { duration: '1m', target: 0 },
  ],
  '10k': [
    { duration: '2m', target: 1000 },
    { duration: '3m', target: 5000 },
    { duration: '5m', target: 10000 },
    { duration: '2m', target: 0 },
  ],
};

export const options = {
  stages: STAGE_PROFILES[PROFILE] || STAGE_PROFILES['1k'],
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<500', 'p(99)<1200'],
  },
};

export default function () {
  // 1. Liveness & Readiness checks
  const liveRes = http.get(`${BASE_URL}/api/health/live`);
  check(liveRes, { 'live 200': (r) => r.status === 200 });

  const roomsRes = http.get(`${BASE_URL}/api/rooms`);
  check(roomsRes, { 'rooms 200/429': (r) => r.status === 200 || r.status === 429 });

  const plansRes = http.get(`${BASE_URL}/api/subscriptions/plans`);
  check(plansRes, { 'plans 200/429': (r) => r.status === 200 || r.status === 429 });

  const iceRes = http.get(`${BASE_URL}/api/webrtc/ice-servers`);
  check(iceRes, { 'ice 200/429': (r) => r.status === 200 || r.status === 429 });

  // 2. Light WebSocket handshake + ping/pong test for 10% of VUs
  if (__VU % 10 === 0) {
    const res = ws.connect(`${WS_URL}`, {}, (socket) => {
      socket.on('open', () => {
        socket.send(JSON.stringify({ type: 'ping' }));
      });
      socket.on('message', (msg) => {
        if (String(msg).includes('pong')) {
          socket.close();
        }
      });
      socket.setTimeout(() => socket.close(), 2000);
    });
    check(res, { 'ws handshake 101': (r) => r && r.status === 101 });
  }

  sleep(1);
}
