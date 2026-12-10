// IronLogs push service (Cloudflare Worker).
// The app tells it when a rest ends; at that moment it sends a "Rest over" push notification,
// so the alert also arrives while another app is open or the phone is locked.
//
//   POST /schedule  { sub, in, seq }  notify `in` ms from now, replacing any earlier time
//   POST /cancel    { sub, seq }      forget the pending notification
//
// `in` is a duration, so a phone clock that is off doesn't matter. One Durable Object per phone (per push
// subscription) holds the pending time and an alarm. `seq` only grows on the phone, so a late-arriving
// older request can't undo a newer one. Nothing about workouts is sent or stored: only the subscription,
// the end time and `seq`; all of it is deleted a day after the last rest.

import { b64uDecode, buildPushRequest } from './webpush.js';

const MAX_BODY = 4096;
const MAX_IN_MS = 3600 * 1000; // rests are at most 15 min (+ adjustments); allow up to an hour
const MAX_SEQ_AHEAD_MS = 24 * 3600 * 1000; // seq is the phone's clock: refuse one far in the future
const CLOCK_BACK_MS = 3600 * 1000; // a seq this far below the last one: the phone's clock moved back
const LATE_LIMIT_MS = 2 * 60 * 1000; // a notification more than 2 min late is no longer useful
const CLEANUP_MS = 24 * 3600 * 1000; // stored data is deleted this long after the last job
// Push services the browsers use (anything else is refused, so this can't be used to POST elsewhere):
// Apple https://web.push.apple.com/<token>, Google https://fcm.googleapis.com/fcm/send/<token> (or /wp/),
// Mozilla https://updates.push.services.mozilla.com/wpush/v2/<token>
const PUSH_HOSTS = ['web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com'];
const PUSH_PATH = /^\/[A-Za-z0-9_\-.:/=+%]{16,900}$/;

function corsHeaders(origin) {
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

// true when the bytes are a real P-256 public key (a point on the curve)
async function usableKey(bytes) {
  try {
    await crypto.subtle.importKey('raw', bytes, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    return true;
  } catch (e) {
    return false;
  }
}

// A browser PushSubscription.toJSON(), checked; null when not usable
export async function cleanSubscription(sub) {
  if (!sub || typeof sub !== 'object' || typeof sub.endpoint !== 'string' || sub.endpoint.length > 1024) return null;
  let url;
  try {
    url = new URL(sub.endpoint);
  } catch (e) {
    return null;
  }
  // exactly https://<push host>/<token>: no port, login, query, fragment or path tricks (".." etc.)
  if (!PUSH_HOSTS.includes(url.hostname) || sub.endpoint !== `https://${url.hostname}${url.pathname}` || !PUSH_PATH.test(url.pathname)) return null;
  const keys = sub.keys || {};
  const p256dh = b64uDecode(keys.p256dh);
  const auth = b64uDecode(keys.auth);
  if (!p256dh || p256dh.length !== 65 || p256dh[0] !== 4 || !auth || auth.length !== 16) return null;
  if (!(await usableKey(p256dh))) return null;
  return { endpoint: sub.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

// The checked job ({ action, sub, seq, at? }), or null for a bad request
export async function parseRequest(action, text, now = Date.now()) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const seq = data.seq;
  if (!Number.isSafeInteger(seq) || seq <= 0 || seq > now + MAX_SEQ_AHEAD_MS) return null;
  const wait = data.in;
  if (action === 'schedule' && (!Number.isSafeInteger(wait) || wait < 0 || wait > MAX_IN_MS)) return null;
  const sub = await cleanSubscription(data.sub);
  if (!sub) return null;
  return action === 'cancel' ? { action, sub, seq } : { action, sub, seq, at: now + wait };
}

// The body as text, or null when it is larger than `max` bytes (read in pieces, never all at once)
export async function readBody(request, max = MAX_BODY) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let o = 0;
  for (const p of parts) {
    bytes.set(p, o);
    o += p.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

// false when this address sent too many requests (Workers Rate Limiting); allowed when there is no limiter
async function withinRateLimit(env, request) {
  if (!env.LIMITER) return true;
  try {
    const { success } = await env.LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
    return success;
  } catch (e) {
    return true; // the limiter itself failed: don't block the app
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const allowed = origin === env.ALLOWED_ORIGIN;
    const cors = allowed ? corsHeaders(origin) : {};

    if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    if (request.method !== 'POST' || (url.pathname !== '/schedule' && url.pathname !== '/cancel')) return reply(404, { error: 'not found' }, cors);
    if (!(await withinRateLimit(env, request))) return reply(429, { error: 'too many requests' }, cors);
    if (!allowed) return reply(403, { error: 'forbidden' });

    const len = Number(request.headers.get('Content-Length'));
    if (len > MAX_BODY) return reply(413, { error: 'too large' }, cors);
    const text = await readBody(request);
    if (text === null) return reply(413, { error: 'too large' }, cors);

    const job = await parseRequest(url.pathname.slice(1), text);
    if (!job) return reply(400, { error: 'bad request' }, cors);

    const stub = env.REST_TIMER.get(env.REST_TIMER.idFromName(job.sub.endpoint));
    const res = await stub.fetch('https://rest-timer/', { method: 'POST', body: JSON.stringify(job) });
    return reply(res.status, await res.json(), cors);
  }
};

// The push service's reason, short and without addresses (never logs the endpoint or keys)
async function failureReason(res) {
  let text = '';
  try {
    text = await res.text();
  } catch (e) {
    // no body
  }
  return text.replace(/https?:\/\/\S+/g, '<url>').replace(/\s+/g, ' ').trim().slice(0, 200);
}

export class RestTimer {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    const job = await request.json();
    const storage = this.state.storage;
    const lastSeq = (await storage.get('seq')) || 0;
    // newer, or much older because the phone's clock was set back (then it is the phone's latest)
    if (!(job.seq > lastSeq || job.seq < lastSeq - CLOCK_BACK_MS)) return reply(200, { ok: true, ignored: 'older request' });
    await storage.put('seq', job.seq);
    if (job.action === 'cancel') {
      await storage.delete('job');
      await storage.setAlarm(Date.now() + CLEANUP_MS); // the single alarm becomes the cleanup
      return reply(200, { ok: true });
    }
    await storage.put('job', { sub: job.sub, at: job.at, seq: job.seq });
    await storage.setAlarm(Math.max(job.at, Date.now())); // replaces a cleanup alarm or an earlier time
    return reply(200, { ok: true });
  }

  // The job is done (sent, refused for good, or too late): forget it, unless a newer one replaced it meanwhile
  async finish(job) {
    const storage = this.state.storage;
    const current = await storage.get('job');
    if (!current || current.seq !== job.seq) return; // replaced or cancelled: that request set the alarm
    await storage.delete('job');
    await storage.setAlarm(Date.now() + CLEANUP_MS);
  }

  async alarm() {
    const storage = this.state.storage;
    const job = await storage.get('job');
    if (!job) {
      // cleanup alarm: nothing pending, so delete everything (this never sends anything)
      await storage.deleteAlarm();
      await storage.deleteAll();
      return;
    }
    if (Date.now() < job.at - 1000) {
      await storage.setAlarm(job.at); // early (shouldn't happen): wait for the real time
      return;
    }
    if (Date.now() - job.at > LATE_LIMIT_MS) {
      await this.finish(job);
      return;
    }
    let req;
    try {
      req = await buildPushRequest(
        job.sub,
        { type: 'rest-over', at: job.at },
        { publicKey: this.env.VAPID_PUBLIC_KEY, privateJwk: this.env.VAPID_PRIVATE_JWK, subject: this.env.VAPID_SUBJECT },
        { ttl: 60, urgency: 'high', topic: 'rest' }
      );
    } catch (e) {
      // bad subscription key or missing/broken VAPID key: retrying can't help
      console.error(`push dropped: could not build the message (${e && e.name})`);
      await this.finish(job);
      return;
    }
    let res;
    try {
      res = await fetch(req.url, req.init);
    } catch (e) {
      throw new Error('push service unreachable'); // network error: throwing makes Cloudflare retry shortly
    }
    if (!res.ok) console.log(`push service ${res.status}: ${await failureReason(res)}`);
    else if (res.body) res.body.cancel().catch(() => {});
    // 5xx / 429: the push service had a hiccup; retry
    if (res.status >= 500 || res.status === 429) throw new Error(`push service ${res.status}`);
    // sent, or refused for good (e.g. 404/410: the phone turned notifications off): either way, done
    await this.finish(job);
  }
}
