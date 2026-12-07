/*
 * السلوت اللي عدّى من غير رفع لازم يبان للمستخدم، مش يختفي.
 * الكرون بيعلّمه skipped بسبب no_attempt، وبيدّي إشعار، والـAPI بيرجّعه في missed
 * عشان اللوحة تعرضه. النافذة ٢ ساعة (SLOT_GRACE_MS).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { handleAutopilot, runAutopilot } from "../src/autopilot/routes.mjs";
import { SLOT_GRACE_MS } from "../src/autopilot/schedule.mjs";
import { seal, randomKeyB64url } from "../src/autopilot/tokens.mjs";
import * as S from "../src/autopilot/store.mjs";
import { setPublishConsent } from "../src/autopilot/consent.mjs";
import { FakeD1 } from "./helpers/fake-d1.mjs";

const PROJECT = "booming-banner-477420-h3";
const TOKEN_KEY = randomKeyB64url();
const UID = "u1";

class FakeKV {
  constructor() { this.map = new Map(); }
  #key(k) { if (typeof k !== "string") throw new Error(`KV key must be a string, got ${typeof k}`); return k; }
  async get(k) { k = this.#key(k); return this.map.has(k) ? this.map.get(k) : null; }
  async put(k, v) { this.map.set(this.#key(k), String(v)); }
  async delete(k) { this.map.delete(this.#key(k)); }
  async list({ prefix = "" } = {}) {
    const names = [...this.map.keys()].filter(k => k.startsWith(prefix)).sort();
    return { keys: names.map(name => ({ name })), list_complete: true };
  }
}

class FakeR2 {
  constructor() { this.store = new Map(); }
  async put(k, v, opts = {}) {
    if (opts.onlyIf && opts.onlyIf.etagDoesNotMatch === "*" && this.store.has(k)) return null;
    this.store.set(k, v);
    return { key: k };
  }
  async get(k) { return this.store.has(k) ? { arrayBuffer: async () => this.store.get(k) } : null; }
  async delete(k) { this.store.delete(k); }
  async list({ prefix = "" } = {}) {
    return { objects: [...this.store.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) };
  }
}

async function seed() {
  const kv = new FakeKV();
  const r2 = new FakeR2();
  await S.saveSettings(kv, UID, { enabled: true, per_day: 3, start_hour: 8, tz: "Africa/Cairo" }, null);
  await S.saveConnection(kv, UID, {
    platform: "youtube", channel_id: "c1", channel_title: "قناة",
    refresh_token: await seal(TOKEN_KEY, "refresh"), status: "connected",
  });
  await setPublishConsent(kv, UID, { channel_title: "قناة تجريبية", per_day: 3, visibility: "private" });
  await kv.put(`ap:autopilot:${UID}`, "1");
  // المستخدم شغّل الأتمتة قبل كده، فالسلوتات الفايتة بتاعته فعلًا
  const stored = JSON.parse(await kv.get(S.K.settings(UID)));
  stored.updated_at = "2026-12-01T00:00:00.000Z";
  await kv.put(S.K.settings(UID), JSON.stringify(stored));
  const item = await S.addToLibrary(kv, UID, { blob_key: "u/u1/a.mp4", title: "أ" });
  await r2.put(item.blob_key, new Uint8Array([1, 2, 3]));
  const env = {
    KV: kv, VIDEOS: r2, DB: new FakeD1(), GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "sec",
    TOKEN_KEY, FIREBASE_PROJECT_ID: PROJECT,
  };
  return { kv, r2, env };
}

// 13:00 القاهرة: سلوت 08:00 عدّى نافذته (٥ ساعات)، وسلوت 16:00 لسه جاي.
const NOW = new Date("2026-12-07T11:00:00.000Z");

test("سلوت عدّى نافذة الـ٢ ساعة من غير رفع: بيتعلّم skipped + إشعار + بيظهر في missed", async () => {
  const { kv, env } = await seed();
  const uploadCalls = [];
  const fetchImpl = async (url) => { uploadCalls.push(String(url)); throw new Error(`unexpected ${url}`); };

  const run = await runAutopilot(env, NOW, { fetchImpl });
  console.log("run =", JSON.stringify(run));
  const slot = await S.getSlot(kv, UID, "2026-12-07T08");
  console.log("slot 2026-12-07T08 =", JSON.stringify(slot));
  const notifs = await S.getNotifications(kv, UID);
  console.log("notifications =", JSON.stringify(notifs.map(n => ({ kind: n.kind, slot: n.slot, text: n.text }))));

  assert.equal(run.uploaded, 0);
  assert.equal(uploadCalls.length, 0);
  assert.equal(slot.state, "skipped");
  assert.equal(slot.reason, "no_attempt");
  assert.ok(run.missed >= 1, "الكرون حسب السلوتات الفايتة");
  assert.ok(notifs.some(n => n.kind === "slot_skipped" && n.slot === "2026-12-07T08"), "فيه إشعار للمستخدم");

  // تشغيل تاني: مايكررش الإشعارات ولا يعيد تعليم نفس السلوت
  const before = notifs.length;
  const run2 = await runAutopilot(env, NOW, { fetchImpl });
  console.log("run 2 =", JSON.stringify(run2));
  assert.equal(run2.missed, 0);
  assert.equal((await S.getNotifications(kv, UID)).length, before);

  // الـAPI بيرجّعها في missed عشان اللوحة تعرضها
  const signer = await makeSigner();
  globalThis.fetch = async (url) => {
    if (String(url).includes("securetoken@system.gserviceaccount.com")) {
      return new Response(JSON.stringify({ keys: [signer.jwk] }), { status: 200 });
    }
    throw new Error(`unexpected ${url}`);
  };
  const req = new Request("https://quranreels.chatora.us.ci/api/autopilot", {
    headers: { authorization: `Bearer ${await idToken(signer, UID)}` },
  });
  const res = await handleAutopilot(req, env, new URL(req.url));
  const body = await res.json();
  console.log("GET /api/autopilot.missed =", JSON.stringify(body.missed));
  const hit = body.missed.find(m => m.slot === "2026-12-07T08");
  assert.ok(hit, "السلوت الفايت موجود في missed");
  assert.equal(hit.state, "skipped");
  assert.equal(hit.reason, "no_attempt");
});

test("النافذة ٢ ساعة بالظبط: سلوت لسه جوه النافذة مايتعلّمش فايت", async () => {
  const { kv, env } = await seed();
  assert.equal(SLOT_GRACE_MS, 2 * 60 * 60 * 1000, "النافذة ساعتين");
  const inside = new Date(Date.parse("2026-12-07T07:30:00.000Z")); // 09:30 القاهرة: 08:00 عمره ١.٥ ساعة
  const run = await runAutopilot(env, inside, { fetchImpl: async () => { throw new Error("no fetch expected"); } });
  console.log("run at 09:30 Cairo =", JSON.stringify(run));
  const slot = await S.getSlot(kv, UID, "2026-12-07T08");
  console.log("slot =", JSON.stringify(slot));
  assert.notEqual(slot?.state, "skipped", "لسه جوه النافذة، مايتعلّمش فايت");
});

test("مستخدم شغّل الأتمتة بعد السلوت: مايتعلّمش فايت (مفيش إشعارات كاذبة)", async () => {
  const { kv, env } = await seed();
  const stored = JSON.parse(await kv.get(S.K.settings(UID)));
  stored.updated_at = "2026-12-07T09:00:00.000Z"; // شغّل الأتمتة 11:00 القاهرة
  await kv.put(S.K.settings(UID), JSON.stringify(stored));
  const run = await runAutopilot(env, NOW, { fetchImpl: async () => { throw new Error("no fetch expected"); } });
  console.log("run (enabled 11:00, now 13:00) =", JSON.stringify(run));
  const notifs = await S.getNotifications(kv, UID);
  console.log("notifications =", JSON.stringify(notifs.map(n => n.kind + ":" + n.slot)));
  assert.equal(run.missed, 0, "سلوتات قبل التشغيل مش بتتعلّم فايتة");
  assert.equal(notifs.filter(n => n.kind === "slot_skipped").length, 0);
});

/* ---- توقيع Firebase ID token بمفتاح محلي، زي اختبار العزل ---- */
function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));

async function makeSigner() {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const kid = `k-${Math.random().toString(36).slice(2)}`;
  return {
    kid,
    jwk: { kty: jwk.kty, n: jwk.n, e: jwk.e, kid, alg: "RS256", use: "sig" },
    sign: async (t) => b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(t)))),
  };
}

async function idToken(signer, uid) {
  const now = Math.floor(Date.now() / 1000);
  const head = enc({ alg: "RS256", kid: signer.kid, typ: "JWT" });
  const body = enc({
    iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, user_id: uid,
    iat: now - 10, exp: now + 600,
  });
  return `${head}.${body}.${await signer.sign(`${head}.${body}`)}`;
}

test("إعداد ناقص (D1 مش مربوط): بيبان للمستخدم في اللوحة وفي إشعار واحد باليوم", async () => {
  const { kv, env } = await seed();
  const broken = { ...env };
  delete broken.DB;

  // ١) اللوحة بتقول للمستخدم إن فيه مشكلة
  const signer = await makeSigner();
  globalThis.fetch = async (url) => {
    if (String(url).includes("securetoken@system.gserviceaccount.com")) {
      return new Response(JSON.stringify({ keys: [signer.jwk] }), { status: 200 });
    }
    throw new Error(`unexpected ${url}`);
  };
  const req = new Request("https://quranreels.chatora.us.ci/api/autopilot", {
    headers: { authorization: `Bearer ${await idToken(signer, UID)}` },
  });
  const body = await (await handleAutopilot(req, broken, new URL(req.url))).json();
  console.log("GET health =", JSON.stringify(body.health));
  assert.equal(body.health.ok, false);
  assert.equal(body.health.storage, true);
  assert.equal(body.health.lock, false);

  // ٢) الكرون مابيرفعش، وبيبعت إشعار واحد باليوم
  const run1 = await runAutopilot(broken, NOW, { fetchImpl: async () => { throw new Error("no fetch expected"); } });
  console.log("run1 =", JSON.stringify(run1));
  assert.equal(run1.error, "bindings_missing");
  assert.equal(run1.uploaded, 0);
  const notifs = await S.getNotifications(kv, UID);
  console.log("notifications =", JSON.stringify(notifs.map(n => n.kind)));
  assert.equal(notifs.filter(n => n.kind === "config_error").length, 1);

  const run2 = await runAutopilot(broken, new Date(NOW.getTime() + 15 * 60 * 1000), { fetchImpl: async () => { throw new Error("no fetch expected"); } });
  assert.equal(run2.error, "bindings_missing");
  assert.equal((await S.getNotifications(kv, UID)).filter(n => n.kind === "config_error").length, 1, "مايكررش الإشعار");
});
