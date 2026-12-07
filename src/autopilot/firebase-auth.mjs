/**
 * Firebase ID token verification for the Worker.
 *
 * The site signs users in with Firebase (project booming-banner-477420-h3). The
 * frontend sends the ID token as `Authorization: Bearer <idToken>`; this module
 * checks the RS256 signature against Google's public keys and the standard claims.
 * Nothing else in the autopilot trusts a user id from the request.
 */

const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const cache = new Map(); // url -> { keys, fetchedAt }
const JWKS_TTL_MS = 60 * 60 * 1000;

function b64urlToBytes(text) {
  const s = String(text).replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeJson(segment) {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(segment)));
}

async function getKeys(url, fetchImpl, now, kid) {
  const hit = cache.get(url);
  const fresh = hit && now - hit.fetchedAt < JWKS_TTL_MS;
  // A kid we have never seen means Google rotated keys: refetch instead of failing.
  if (fresh && (!kid || hit.keys.some(k => k.kid === kid))) return hit.keys;
  const r = await fetchImpl(url);
  if (!r.ok) throw new Error(`JWKS fetch failed (${r.status})`);
  const j = await r.json();
  const keys = Array.isArray(j.keys) ? j.keys : [];
  cache.set(url, { keys, fetchedAt: now });
  return keys;
}

export async function verifyIdToken(token, { projectId, now = Date.now(), fetchImpl = fetch, jwksUrl = JWKS_URL } = {}) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("token malformed");
  const [h, p, s] = parts;
  const header = decodeJson(h);
  if (header.alg !== "RS256") throw new Error("unexpected alg");
  const claims = decodeJson(p);

  const keys = await getKeys(jwksUrl, fetchImpl, now, header.kid);
  const jwk = keys.find(k => k.kid === header.kid) || keys[0];
  if (!jwk) throw new Error("no signing key");

  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlToBytes(s),
    new TextEncoder().encode(`${h}.${p}`),
  );
  if (!ok) throw new Error("bad signature");

  const nowSec = Math.floor(now / 1000);
  if (typeof claims.exp !== "number" || claims.exp <= nowSec) throw new Error("token expired");
  if (typeof claims.iat !== "number" || claims.iat > nowSec + 300) throw new Error("token issued in the future");
  if (claims.aud !== projectId) throw new Error("wrong audience");
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) throw new Error("wrong issuer");
  if (!claims.sub || typeof claims.sub !== "string") throw new Error("no subject");

  return { uid: claims.sub, claims };
}

/** Pull the caller's uid out of the request, or null. */
export async function requireUser(request, env, opts = {}) {
  const auth = request.headers.get("authorization") || "";
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (!m) return null;
  try {
    const { uid } = await verifyIdToken(m[1], { projectId: env.FIREBASE_PROJECT_ID, ...opts });
    return uid;
  } catch {
    return null;
  }
}
