import http from 'k6/http';
import { check, sleep } from 'k6';
import ws from 'k6/ws';

/**
 * LernWelt Comprehensive Staging Load Test Suite (k6)
 * Covers: health, authenticated API requests, room listing & messaging,
 * user presence, WebRTC ICE discovery, WebSocket connections & room broadcasts.
 *
 * RUN ONLY AGAINST AN ISOLATED STAGING ENVIRONMENT:
 *   k6 run -e BASE_URL=https://staging.example.com -e PROFILE=1k -e AUTH_TOKEN=... load-tests/k6-lernwelt.js
 *   k6 run -e BASE_URL=https://staging.example.com -e PROFILE=5k -e AUTH_TOKEN=... load-tests/k6-lernwelt.js
 *   k6 run -e BASE_URL=https://staging.example.com -e PROFILE=10k -e AUTH_TOKEN=... load-tests/k6-lernwelt.js
 */

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const WS_URL = (__ENV.WS_URL || BASE_URL.replace(/^http/, 'ws')).replace(/\/+$/, '');
const PROFILE = (__ENV.PROFILE || '1k').toLowerCase();
const AUTH_TOKEN = __ENV.AUTH_TOKEN || '';
const TEST_ROOM_ID = __ENV.TEST_ROOM_ID || 'global-english';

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
    checks: ['rate>0.95'],
  },
};

export default function () {
  const uid = `k6_user_${__VU}`;
  const headers = {
    'Content-Type': 'application/json',
    ...(AUTH_TOKEN ? { Authorization: `Bearer ${AUTH_TOKEN}` } : {}),
  };

  // 1. Liveness & core directory APIs
  const liveRes = http.get(`${BASE_URL}/api/health/live`);
  check(liveRes, { 'live 200': (r) => r.status === 200 });

  const roomsRes = http.get(`${BASE_URL}/api/rooms`, { headers });
  check(roomsRes, { 'rooms 200/429': (r) => r.status === 200 || r.status === 429 });

  const plansRes = http.get(`${BASE_URL}/api/subscriptions/plans`, { headers });
  check(plansRes, { 'plans 200/429': (r) => r.status === 200 || r.status === 429 });

  const iceRes = http.get(`${BASE_URL}/api/webrtc/ice-servers?userId=${uid}`, { headers });
  check(iceRes, { 'ice 200/429': (r) => r.status === 200 || r.status === 429 });

  // 2. Authenticated endpoint probe when AUTH_TOKEN supplied
  if (AUTH_TOKEN && __ITER % 5 === 0) {
    const tasksRes = http.get(`${BASE_URL}/api/study-tasks`, { headers });
    check(tasksRes, { 'auth study-tasks 200/429': (r) => r.status === 200 || r.status === 429 });
  }

  // 3. Realistic presence registration & online directory check
  if (__ITER % 3 === 0) {
    const presRes = http.post(
      `${BASE_URL}/api/presence/register`,
      JSON.stringify({
        user: {
          id: uid,
          name: `LoadUser ${__VU}`,
          country: 'Global',
          nativeLanguage: 'English',
        },
      }),
      { headers }
    );
    check(presRes, { 'presence reg 200/429': (r) => r.status === 200 || r.status === 429 });

    const onlineRes = http.get(`${BASE_URL}/api/presence/users`, { headers });
    check(onlineRes, { 'presence list 200/429': (r) => r.status === 200 || r.status === 429 });
  }

  // 4. WebSocket connection, join-room broadcast, chat message + ack, ping/pong (20% of VUs)
  if (__VU % 5 === 0) {
    const res = ws.connect(WS_URL, {}, (socket) => {
      let acked = false;
      socket.on('open', () => {
        socket.send(JSON.stringify({ type: 'ping' }));
        socket.send(
          JSON.stringify({
            type: 'register-user',
            user: { id: uid, name: `LoadUser ${__VU}`, country: 'Global' },
          })
        );
        socket.send(
          JSON.stringify({
            type: 'join-room',
            roomId: TEST_ROOM_ID,
            user: { id: uid, name: `LoadUser ${__VU}` },
          })
        );
        socket.send(
          JSON.stringify({
            type: 'chat-message',
            roomId: TEST_ROOM_ID,
            userId: uid,
            message: {
              id: `k6_${__VU}_${__ITER}`,
              clientMessageId: `cid_${__VU}_${__ITER}`,
              senderId: uid,
              senderName: `LoadUser ${__VU}`,
              text: 'load test ping',
              timestamp: Date.now(),
            },
          })
        );
      });
      socket.on('message', (msg) => {
        const str = String(msg);
        if (str.includes('message-ack')) {
          acked = true;
          socket.close();
        }
      });
      socket.setTimeout(() => {
        check(acked, { 'ws message ack received': (ok) => ok === true });
        socket.close();
      }, 2500);
    });
    check(res, { 'ws handshake 101': (r) => r && r.status === 101 });
  }

  sleep(1);
}
