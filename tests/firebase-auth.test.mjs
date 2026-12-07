import test from "node:test";
import assert from "node:assert/strict";
import { verifyIdToken } from "../src/autopilot/firebase-auth.mjs";

const PROJECT = "booming-banner-477420-h3";
const JWKS = "https://example.test/jwks";

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function enc(obj) {
  return b64url(new TextEncoder().encode(JSON.stringify(obj)));
}

async function makeSigner() {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const kid = `k-${Math.random().toString(36).slice(2)}`;
  return {
    kid,
    jwk: { kty: jwk.kty, n: jwk.n, e: jwk.e, kid, alg: "RS256", use: "sig" },
    sign: async (text) => b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(text)))),
  };
}

function jwksFetch(jwk) {
  return async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
}

function token(signer, claims) {
  return (async () => {
    const head = enc({ alg: "RS256", kid: signer.kid, typ: "JWT" });
    const body = enc(claims);
    return `${head}.${body}.${await signer.sign(`${head}.${body}`)}`;
  })();
}

test("a correctly signed Firebase ID token yields the uid", async () => {
  const signer = await makeSigner();
  const now = Date.parse("2026-12-07T12:00:00Z");
  const jwt = await token(signer, {
    iss: `https://securetoken.google.com/${PROJECT}`,
    aud: PROJECT, sub: "uid-123",
    iat: Math.floor(now / 1000) - 10, exp: Math.floor(now / 1000) + 600,
    user_id: "uid-123",
  });
  const out = await verifyIdToken(jwt, { projectId: PROJECT, now, fetchImpl: jwksFetch(signer.jwk), jwksUrl: JWKS });
  assert.equal(out.uid, "uid-123");
});

test("wrong audience, expired, and tampered tokens are refused", async () => {
  const signer = await makeSigner();
  const now = Date.parse("2026-12-07T12:00:00Z");
  const base = {
    iss: `https://securetoken.google.com/${PROJECT}`,
    aud: PROJECT, sub: "uid-123", iat: Math.floor(now / 1000) - 10, exp: Math.floor(now / 1000) + 600,
  };
  const opts = { projectId: PROJECT, now, fetchImpl: jwksFetch(signer.jwk), jwksUrl: JWKS };

  await assert.rejects(() => (async () => verifyIdToken(await token(signer, { ...base, aud: "other" }), opts))(), /audience/);
  await assert.rejects(() => (async () => verifyIdToken(await token(signer, { ...base, exp: Math.floor(now / 1000) - 5 }), opts))(), /expired/);

  const good = await token(signer, base);
  const [h, p] = good.split(".");
  const forged = `${h}.${enc({ ...base, sub: "attacker" })}.${good.split(".")[2]}`;
  await assert.rejects(() => verifyIdToken(forged, opts), /signature/);
});
