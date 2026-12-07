/*
 * العدّاد على مستوى الطلب:
 *  ١) العدّاد وقف الرفع → المستخدم بياخد إشعار quota، والسيرفر بيسجّل config_error
 *     مرة واحدة في اليوم لكل مشروع (مش مع كل محاولة، ومش مع كل سلوت).
 *  ٢) سقف التصميم ٣٣ حساب لكل مشروع → الحساب الـ٣٤ بيترفض 409 project_cap،
 *     والحساب المفعّل أصلاً مايتقفلش بسببه.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { handleAutopilot, runAutopilot } from "../src/autopilot/routes.mjs";
import { seal, randomKeyB64url } from "../src/autopilot/tokens.mjs";
import * as S from "../src/autopilot/store.mjs";
import { setPublishConsent } from "../src/autopilot/consent.mjs";
import { quotaDayKey, DAILY_UPLOAD_CAP, SAFETY_MARGIN, MAX_ACCOUNTS_PER_PROJECT } from "../src/autopilot/quota.mjs";
import { FakeD1 } from "./helpers/fake-d1.mjs";

const PROJECT = "booming-banner-477420-h3";
const SLOT_NOW = new Date("2026-12-07T06:05:00.000Z"); // 08:05 القاهرة
const CEILING = DAILY_UPLOAD_CAP - SAFETY_MARGIN;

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

const VIDEOS = {
  store: new Map(),
  async get() { return { arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer }; },
  async put(k, v) { this.store.set(k, v); return { key: k }; },
  async delete(k) { this.store.delete(k); },
  async list({ prefix = "" } = {}) {
    return { objects: [...this.store.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) };
  },
};

function googleFetch() {
  const calls = [];
  const impl = async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method });
    if (String(url).includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "at-123", expires_in: 3600 }), { status: 200 });
    }
    if (String(url).includes("/upload/youtube/v3/videos") && opts.method === "POST") {
      return new Response("", {
        status: 200,
        headers: { location: "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc" },
      });
    }
    if (opts.method === "PUT") {
      return new Response(JSON.stringify({ id: "vid-1", status: { uploadStatus: "uploaded", privacyStatus: "private" } }), { status: 200 });
    }
    throw new Error(`unexpected call ${opts.method} ${url}`);
  };
  return { impl, calls };
}

async function setup({ uid = "u1", quota, enabled = true } = {}) {
  VIDEOS.store.clear();
  const kv = new FakeKV();
  const tokenKey = randomKeyB64url();
  await S.saveSettings(kv, uid, { enabled, per_day: 3, start_hour: 8, tz: "Africa/Cairo" }, null);
  await S.saveConnection(kv, uid, {
    platform: "youtube", channel_id: "c1", channel_title: "قناة تجريبية",
    refresh_token: await seal(tokenKey, "refresh-token"), status: "connected",
  });
  await setPublishConsent(kv, uid, { channel_title: "قناة تجريبية", per_day: 3, visibility: "private" });
  await kv.put(`ap:autopilot:${uid}`, "1");
  await S.addToLibrary(kv, uid, { blob_key: `u/${uid}/a.mp4`, title: "فيديو ١", caption: "وصف", hashtags: "#quran" });
  VIDEOS.store.set(`u/${uid}/a.mp4`, new Uint8Array([1, 2, 3, 4]).buffer);
  if (quota !== undefined) await kv.put(`ap:quota:${PROJECT}:${quotaDayKey(SLOT_NOW)}`, String(quota));
  const env = {
    KV: kv, VIDEOS, DB: new FakeD1(), GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "sec",
    TOKEN_KEY: tokenKey, FIREBASE_PROJECT_ID: PROJECT, UPLOAD_PROJECT_ID: PROJECT,
  };
  return { kv, env, tokenKey };
}

/* ---------- ١) العدّاد وقف: إشعار quota + config_error مرة واحدة/يوم ---------- */

test("العدّاد وقف الرفع: مفيش رفع، إشعار quota للمستخدم، وconfig_error واحد بس في اليوم", async () => {
  const { kv, env } = await setup({ quota: CEILING });
  const g = googleFetch();

  const run = await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  console.log("run =", JSON.stringify(run));
  const notifs = await S.getNotifications(kv, "u1");
  console.log("notifications =", JSON.stringify(notifs.map(n => ({ kind: n.kind, text: n.text }))));

  assert.equal(run.uploaded, 0, "مفيش رفعة لما العدّاد واقف");
  assert.ok(run.deferred >= 1, "السلوت اترجّل مش اتحرق");
  assert.equal(g.calls.filter(c => c.method === "PUT").length, 0, "مفيش PUT اتبعت ليوتيوب");
  assert.ok(notifs.some(n => n.kind === "quota"), "المستخدم عرف إن الحصة خلصت");
  assert.equal(notifs.filter(n => n.kind === "config_error").length, 1, "config_error مرة واحدة");

  // تشغيل تاني في نفس اليوم: التحذير مايتكررش
  const run2 = await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  console.log("run 2 =", JSON.stringify(run2));
  const notifs2 = await S.getNotifications(kv, "u1");
  const configErrors = notifs2.filter(n => n.kind === "config_error");
  console.log("config_error count after run 2 =", configErrors.length);
  assert.equal(configErrors.length, 1, "config_error لسه مرة واحدة بعد تشغيل تاني");
  assert.equal(run2.uploaded, 0);

  // ولما اليوم يتغيّر (PT) العلم بيتفتح تاني — بنحط عدّاد بكرة على السقف برضه
  // ٩ ديسمبر ٠٨:٠٥ القاهرة = ٨ ديسمبر ٢٢:٠٥ PT → يوم PT جديد، والسلوت لسه جوه النافذة
  const nextDay = new Date("2026-12-09T06:05:00.000Z");
  await kv.put(`ap:quota:${PROJECT}:${quotaDayKey(nextDay)}`, String(CEILING));
  const run3 = await runAutopilot(env, nextDay, { fetchImpl: g.impl });
  console.log("run next day =", JSON.stringify(run3));
  console.log("dec8 quota key =", await kv.get(`ap:quota:${PROJECT}:${quotaDayKey(nextDay)}`), "| flag =", await kv.get(`ap:health:quota:${PROJECT}:${quotaDayKey(nextDay)}:day`));
  const notifs3 = await S.getNotifications(kv, "u1");
  console.log("config_error count next day =", notifs3.filter(n => n.kind === "config_error").length);
  assert.equal(notifs3.filter(n => n.kind === "config_error").length, 2, "يوم جديد = تحذير جديد");
});

/* ---------- ٢) سقف ٣٣ حساب لكل مشروع ---------- */

const b64url = (bytes) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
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

async function disable(kv, uid) {
  const cur = await S.getSettings(kv, uid);
  const out = await S.saveSettings(kv, uid, { enabled: false }, cur.revision ?? null);
  assert.equal(out.ok, true, "الإيقاف المؤقت للاختبار نجح");
}

async function postSetEnabled(env, signer, uid, enabled, kv) {
  const cur = kv ? await S.getSettings(kv, uid) : null;
  globalThis.fetch = async (url) => {
    if (String(url).includes("securetoken@system.gserviceaccount.com")) {
      return new Response(JSON.stringify({ keys: [signer.jwk] }), { status: 200 });
    }
    throw new Error(`unexpected ${url}`);
  };
  const req = new Request("https://quranreels.chatora.us.ci/api/autopilot", {
    method: "POST",
    headers: { authorization: `Bearer ${await idToken(signer, uid)}`, "content-type": "application/json" },
    body: JSON.stringify({ action: "set_enabled", enabled, expected_revision: cur?.revision ?? null }),
  });
  const res = await handleAutopilot(req, env, new URL(req.url));
  return { status: res.status, body: await res.json() };
}

test(`الحساب رقم ${MAX_ACCOUNTS_PER_PROJECT + 1} بيترفض 409 project_cap، والمفعّل أصلاً مايتقفلش`, async () => {
  const { kv, env } = await setup({ uid: "u34", enabled: false });
  const signer = await makeSigner();

  // ٣٣ حساب مفعّل غير u34
  const others = Array.from({ length: MAX_ACCOUNTS_PER_PROJECT }, (_, i) => `acct-${i + 1}`);
  await kv.put(S.K.index, JSON.stringify(others));

  const rejected = await postSetEnabled(env, signer, "u34", true, kv);
  console.log("34th account =", rejected.status, JSON.stringify(rejected.body));
  assert.equal(rejected.status, 409);
  assert.equal(rejected.body.code, "project_cap");
  const stored = await S.getSettings(kv, "u34");
  assert.equal(stored.enabled, false, "الحساب الـ٣٤ اتفضل مقفول");

  // حساب مفعّل أصلاً مش بيترفض لما يعيد التفعيل (هو محسوب ضمن الـ٣٣)
  await kv.put(S.K.index, JSON.stringify([...others.slice(0, MAX_ACCOUNTS_PER_PROJECT - 1), "u34"]));
  const again = await postSetEnabled(env, signer, "u34", true, kv);
  console.log("already enabled re-enable =", again.status, JSON.stringify(again.body));
  assert.equal(again.status, 200);

  // ولما يبقى فيه مكان (٣٢)، الحساب الجديد بيدخل
  await kv.put(S.K.index, JSON.stringify(others.slice(0, MAX_ACCOUNTS_PER_PROJECT - 1)));
  await disable(kv, "u34");
  const accepted = await postSetEnabled(env, signer, "u34", true, kv);
  console.log("with room =", accepted.status, JSON.stringify(accepted.body));
  assert.equal(accepted.status, 200);
  assert.equal((await S.listEnabledUsers(kv)).length, MAX_ACCOUNTS_PER_PROJECT);
});
