/**
 * Sealing for stored OAuth refresh tokens (AES-GCM, key from the Worker secret
 * TOKEN_KEY as base64url of 32 raw bytes).
 *
 * The sealed value is what sits in KV; the plaintext token never leaves the Worker
 * and is never sent to the browser.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function b64urlEncode(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(text) {
  const s = String(text).replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomKeyB64url() {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  return b64urlEncode(raw);
}

const keyCache = new Map();

export async function importKey(keyB64url) {
  const cached = keyCache.get(keyB64url);
  if (cached) return cached;
  const raw = b64urlDecode(keyB64url);
  if (raw.length !== 32) throw new Error("TOKEN_KEY must be 32 bytes (base64url)");
  const k = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  keyCache.set(keyB64url, k);
  return k;
}

export async function seal(keyB64url, plaintext) {
  const key = await importKey(keyB64url);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(String(plaintext)));
  return `v1.${b64urlEncode(iv)}.${b64urlEncode(new Uint8Array(ct))}`;
}

export async function open(keyB64url, sealed) {
  const parts = String(sealed || "").split(".");
  if (parts.length !== 3 || parts[0] !== "v1") throw new Error("sealed value malformed");
  const key = await importKey(keyB64url);
  const iv = b64urlDecode(parts[1]);
  const ct = b64urlDecode(parts[2]);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return decoder.decode(pt);
}
