// Web Push sending with WebCrypto only (no libraries):
// VAPID sign-in (RFC 8292) and payload encryption (RFC 8291, aes128gcm).

const te = new TextEncoder();

export function b64uEncode(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// null when the text is not valid base64url
export function b64uDecode(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]*$/.test(str)) return null;
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  try {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  } catch (e) {
    return null;
  }
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

// Encrypts `plaintext` (Uint8Array) for one subscription. p256dh: 65-byte public key, auth: 16-byte secret.
export async function encryptPayload(p256dh, auth, plaintext) {
  const uaPublic = await crypto.subtle.importKey('raw', p256dh, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaPublic }, local.privateKey, 256));

  const ikm = await hkdf(auth, shared, concat(te.encode('WebPush: info\0'), p256dh, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);

  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // one record: the content, then the 0x02 "last record" delimiter
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(plaintext, new Uint8Array([2]))));

  const header = new Uint8Array(21); // salt(16) | record size(4) | key length(1)
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  return concat(header, asPublic, cipher);
}

let signingKey = null;
let signingKeySource = '';
async function getSigningKey(privateJwk) {
  if (signingKey && signingKeySource === privateJwk) return signingKey;
  signingKey = await crypto.subtle.importKey('jwk', JSON.parse(privateJwk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  signingKeySource = privateJwk;
  return signingKey;
}

// "vapid t=<JWT>, k=<public key>" for the push service that owns `endpoint`
export async function vapidAuthorization(endpoint, { publicKey, privateJwk, subject }, nowSec = Math.floor(Date.now() / 1000)) {
  const header = b64uEncode(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64uEncode(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: nowSec + 12 * 3600, sub: subject })));
  const unsigned = `${header}.${claims}`;
  // WebCrypto returns the raw r|s signature, which is exactly the JWT (JOSE) format
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await getSigningKey(privateJwk), te.encode(unsigned));
  return `vapid t=${unsigned}.${b64uEncode(sig)}, k=${publicKey}`;
}

// The request for one push: { url, init } for fetch(). Throws when the key or VAPID settings are unusable.
export async function buildPushRequest(subscription, payloadObj, vapid, { ttl = 60, urgency = 'high', topic = '' } = {}) {
  const body = await encryptPayload(
    b64uDecode(subscription.keys.p256dh),
    b64uDecode(subscription.keys.auth),
    te.encode(JSON.stringify(payloadObj))
  );
  const headers = {
    Authorization: await vapidAuthorization(subscription.endpoint, vapid),
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(ttl),
    Urgency: urgency
  };
  if (topic) headers.Topic = topic;
  return { url: subscription.endpoint, init: { method: 'POST', headers, body } };
}
