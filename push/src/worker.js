// IronLogs push service (Cloudflare Worker).
// The app tells it when a rest ends; at that moment it sends a "Rest over" push notification,
// so the alert also arrives while another app is open or the phone is locked.
//
//   POST /schedule  { sub, at, seq }  notify at `at` (ms since 1970), replacing any earlier time
//   POST /cancel    { sub, seq }      forget the pending notification
//
// One Durable Object per phone (per push subscription) holds the pending time and an alarm.
// `seq` only ever grows on the phone, so a late-arriving older request can't undo a newer one.
// Nothing about workouts is sent or stored: only the subscription, the end time and `seq`.

import { b64uDecode, sendPush } from './webpush.js';

const MAX_BODY = 4096;
const MAX_AHEAD_MS = 3600 * 1000; // rests are at most 15 min (+ adjustments); allow up to an hour
const LATE_LIMIT_MS = 2 * 60 * 1000; // a notification more than 2 min late is no longer useful
// Push services the browsers use (anything else is refused, so this can't be used to POST elsewhere)
const PUSH_HOSTS = [
  /^web\.push\.apple\.com$/,
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/
];

function corsHeaders(env, origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}

function reply(status, data, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

// A browser PushSubscription.toJSON(), checked; null when not usable
export function cleanSubscription(sub) {
  if (!sub || typeof sub !== 'object' || typeof sub.endpoint !== 'string' || sub.endpoint.length > 1024) return null;
  let url;
  try {
    url = new URL(sub.endpoint);
  } catch (e) {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !PUSH_HOSTS.some((re) => re.test(url.hostname))) return null;
  const keys = sub.keys || {};
  const p256dh = b64uDecode(keys.p256dh);
  const auth = b64uDecode(keys.auth);
  if (!p256dh || p256dh.length !== 65 || p256dh[0] !== 4 || !auth || auth.length !== 16) return null;
  return { endpoint: sub.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

export function parseRequest(action, text, now = Date.now()) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const sub = cleanSubscription(data.sub);
  const seq = data.seq;
  if (!sub || !Number.isSafeInteger(seq) || seq <= 0) return null;
  if (action === 'cancel') return { action, sub, seq };
  const at = data.at;
  if (!Number.isSafeInteger(at) || at < now - 5000 || at > now + MAX_AHEAD_MS) return null;
  return { action, sub, seq, at };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const allowed = origin === env.ALLOWED_ORIGIN;
    const cors = allowed ? corsHeaders(env, origin) : {};

    if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    if (request.method !== 'POST' || (url.pathname !== '/schedule' && url.pathname !== '/cancel')) return reply(404, { error: 'not found' }, cors);
    if (!allowed) return reply(403, { error: 'forbidden' });

    const len = Number(request.headers.get('Content-Length') || 0);
    if (len > MAX_BODY) return reply(413, { error: 'too large' }, cors);
    const text = await request.text();
    if (text.length > MAX_BODY) return reply(413, { error: 'too large' }, cors);

    const job = parseRequest(url.pathname.slice(1), text);
    if (!job) return reply(400, { error: 'bad request' }, cors);

    const stub = env.REST_TIMER.get(env.REST_TIMER.idFromName(job.sub.endpoint));
    const res = await stub.fetch('https://rest-timer/', { method: 'POST', body: JSON.stringify(job) });
    return reply(res.status, await res.json(), cors);
  }
};

export class RestTimer {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    const job = await request.json();
    const storage = this.state.storage;
    const lastSeq = (await storage.get('seq')) || 0;
    if (job.seq <= lastSeq) return reply(200, { ok: true, ignored: 'older request' });
    await storage.put('seq', job.seq);
    if (job.action === 'cancel') {
      await storage.delete('job');
      await storage.deleteAlarm();
      return reply(200, { ok: true });
    }
    await storage.put('job', { sub: job.sub, at: job.at });
    await storage.setAlarm(Math.max(job.at, Date.now()));
    return reply(200, { ok: true });
  }

  async alarm() {
    const storage = this.state.storage;
    const job = await storage.get('job');
    if (!job) return;
    if (Date.now() - job.at > LATE_LIMIT_MS) {
      await storage.delete('job');
      return;
    }
    const res = await sendPush(
      job.sub,
      { type: 'rest-over', at: job.at },
      { publicKey: this.env.VAPID_PUBLIC_KEY, privateJwk: this.env.VAPID_PRIVATE_JWK, subject: this.env.VAPID_SUBJECT },
      { ttl: 60, urgency: 'high', topic: 'rest' }
    );
    // 5xx / 429: the push service had a hiccup; throwing makes Cloudflare retry the alarm shortly
    if (res.status >= 500 || res.status === 429) throw new Error(`push service ${res.status}`);
    // sent, or refused for good (e.g. 404/410: the phone turned notifications off): either way, done
    const current = await storage.get('job');
    if (current && current.at === job.at) await storage.delete('job');
  }
}
