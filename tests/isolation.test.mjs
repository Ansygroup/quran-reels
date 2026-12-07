/*
 * اختبار عزل بين مستخدمين — على مستوى الـHTTP مش على مستوى الدوال.
 * كل طلب بيتبعت بـFirebase ID token موقّع (مفتاح محلي)، والسيرفر بيستخرج uid
 * من التوكن فقط. جوجل نفسه مزيّف (JWKS + token + upload).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { handleAutopilot, runAutopilot } from "../src/autopilot/routes.mjs";
import { seal, randomKeyB64url } from "../src/autopilot/tokens.mjs";
import * as S from "../src/autopilot/store.mjs";
import { setPublishConsent } from "../src/autopilot/consent.mjs";
import { FakeD1 } from "./helpers/fake-d1.mjs";

const PROJECT = "booming-banner-477420-h3";
const TOKEN_KEY = randomKeyB64url();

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
  keysFor(uid) { return [...this.map.keys()].filter(k => k.includes(uid)).sort(); }
}

class FakeR2 {
  constructor() { this.store = new Map(); this.deleted = []; }
  async put(k, v, opts = {}) {
    if (opts.onlyIf && opts.onlyIf.etagDoesNotMatch === "*" && this.store.has(k)) return null;
    this.store.set(k, v);
    return { key: k };
  }
  async list({ prefix = "" } = {}) {
    return { objects: [...this.store.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) };
  }
  async delete(k) { this.deleted.push(k); this.store.delete(k); }
  async get(k) { return this.store.has(k) ? { arrayBuffer: async () => this.store.get(k) } : null; }
}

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

async function seed(kv, r2, uid, { channel, video, publishedAgoDays = 0 } = {}) {
  await S.saveSettings(kv, uid, { enabled: true, per_day: 3, start_hour: 8, tz: "Africa/Cairo" }, null);
  await S.saveConnection(kv, uid, {
    platform: "youtube", channel_id: `ch-${uid}`, channel_title: channel,
    refresh_token: await seal(TOKEN_KEY, `refresh-${uid}`), status: "connected",
  });
  await setPublishConsent(kv, uid, { channel_title: "قناة تجريبية", per_day: 3, visibility: "private" });
  await kv.put(`ap:autopilot:${uid}`, "1");
  const item = await S.addToLibrary(kv, uid, { blob_key: `u/${uid}/v.mp4`, title: video });
  await r2.put(item.blob_key, new Uint8Array([1, 2, 3]));
  if (publishedAgoDays) {
    await S.markVideoUsed(kv, uid, item.id, new Date(Date.now() - publishedAgoDays * 86400000).toISOString());
  }
  await S.putSlot(kv, uid, "2026-12-07T08", { state: "done", video_id: item.id });
  await S.notify(kv, uid, { kind: "uploaded", text: `إشعار ${uid}` });
  return item;
}

test("عزل مستخدمين: كل واحد يشوف بياناته بس، وحذف A مايمسّش B، والاحتفاظ مايمسّش الجديد", async () => {
  const kv = new FakeKV();
  const r2 = new FakeR2();
  const signer = await makeSigner();
  const env = {
    KV: kv, VIDEOS: r2, DB: new FakeD1(), GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "sec",
    TOKEN_KEY, OAUTH_STATE_KEY: "state-key-32-bytes-for-tests-abc", FIREBASE_PROJECT_ID: PROJECT,
  };
  const googleCalls = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    googleCalls.push({ u, m: opts.method || "GET" });
    if (u.includes("securetoken@system.gserviceaccount.com")) {
      return new Response(JSON.stringify({ keys: [signer.jwk] }), { status: 200 });
    }
    if (u.includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }), { status: 200 });
    }
    if (u.includes("/upload/youtube/v3/videos") && opts.method === "POST") {
      return new Response("", { status: 200, headers: { location: "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=x" } });
    }
    if (opts.method === "PUT") {
      return new Response(JSON.stringify({ id: "vid", status: { uploadStatus: "uploaded" } }), { status: 200 });
    }
    throw new Error(`unexpected ${u}`);
  };

  const A = "userA", B = "userB";
  const videoA = await seed(kv, r2, A, { channel: "قناة أ", video: "فيديو أ", publishedAgoDays: 40 });
  const videoB = await seed(kv, r2, B, { channel: "قناة ب", video: "فيديو ب", publishedAgoDays: 1 });

  const call = async (uid, path, init = {}) => {
    const headers = { ...(init.headers || {}) };
    if (uid) headers.authorization = `Bearer ${await idToken(signer, uid)}`;
    const req = new Request(`https://quranreels.chatora.us.ci${path}`, { ...init, headers });
    return handleAutopilot(req, env, new URL(req.url));
  };

  // ١) مفاتيح كل مستخدم منفصلة تمامًا
  const keysA = kv.keysFor(A);
  const keysB = kv.keysFor(B);
  console.log("keys(A) =", keysA);
  console.log("keys(B) =", keysB);
  const shared = keysA.filter(k => keysB.includes(k));
  assert.deepEqual(shared, []);
  assert.ok(!keysA.some(k => k.includes(B)));

  // ٢) A يقرأ حالته: قناته ومكتبته وإشعاراته بس
  const readA = await (await call(A, "/api/autopilot")).json();
  const readB = await (await call(B, "/api/autopilot")).json();
  console.log("GET /api/autopilot as A =", JSON.stringify({
    channel: readA.connection.channel_title, library: readA.library,
    notifications: readA.notifications.map(n => n.text),
  }));
  console.log("GET /api/autopilot as B =", JSON.stringify({
    channel: readB.connection.channel_title, library: readB.library,
    notifications: readB.notifications.map(n => n.text),
  }));
  assert.equal(readA.connection.channel_title, "قناة أ");
  assert.equal(readB.connection.channel_title, "قناة ب");
  assert.deepEqual(readA.notifications.map(n => n.text), [`إشعار ${A}`]);
  assert.deepEqual(readB.notifications.map(n => n.text), [`إشعار ${B}`]);

  // ٣) بدون توكن: مرفوض
  const anon = await call(null, "/api/autopilot");
  console.log("GET /api/autopilot without token =", anon.status, JSON.stringify(await anon.json()));
  assert.equal(anon.status, 401);

  // ٤) A يحاول ينشر فيديو من مكتبة B
  const cross = await call(A, "/api/publish", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "now", video_id: videoB.id }),
  });
  console.log("POST /api/publish (A, video of B) =", cross.status, JSON.stringify(await cross.json()));
  assert.equal(cross.status, 404);

  // ٥) A يحذف بياناته: B يفضل كامل
  const purge = await call(A, "/api/autopilot", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "delete_all", confirm: "DELETE" }),
  });
  const purgeBody = await purge.json();
  console.log("POST delete_all as A =", purge.status, JSON.stringify(purgeBody));
  assert.equal(purge.status, 200);

  console.log("after purge — library B =", JSON.stringify((await S.getLibrary(kv, B)).map(v => v.title)));
  console.log("after purge — conn B =", JSON.stringify(await S.getConnection(kv, B)).slice(0, 120));
  console.log("after purge — notif B =", JSON.stringify((await S.getNotifications(kv, B)).map(n => n.text)));
  console.log("after purge — slot B =", JSON.stringify(await S.getSlot(kv, B, "2026-12-07T08")));
  console.log("after purge — library A =", JSON.stringify(await S.getLibrary(kv, A)));
  console.log("after purge — conn A =", JSON.stringify(await S.getConnection(kv, A)));
  console.log("after purge — notif A =", JSON.stringify(await S.getNotifications(kv, A)));
  console.log("after purge — R2 deleted =", JSON.stringify(r2.deleted));

  assert.equal((await S.getLibrary(kv, B)).length, 1);
  assert.equal((await S.getConnection(kv, B)).status, "connected");
  assert.equal((await S.getNotifications(kv, B)).length, 1);
  assert.equal((await S.getSlot(kv, B, "2026-12-07T08")).state, "done");
  assert.deepEqual(r2.deleted, [`u/${A}/v.mp4`]);
  assert.equal((await S.getLibrary(kv, A)).length, 0);
  assert.equal(await S.getConnection(kv, A), null);

  // ٦) الاحتفاظ: A قديم (40 يوم) اتمسح، B جديد (يوم) مااتلمسش
  const sweep = await S.retentionSweep(env, new Date());
  console.log("retentionSweep =", JSON.stringify(sweep));
  console.log("R2 deleted after sweep =", JSON.stringify(r2.deleted));
  console.log("library B after sweep =", JSON.stringify((await S.getLibrary(kv, B)).map(v => v.title)));
  assert.ok(r2.deleted.includes(`u/${A}/v.mp4`));
  // B اترفع برضه، فالبلوب بتاعه بيتمسح بالسياسة الجديدة، والميتاداتا بتفضل
  assert.ok(r2.deleted.includes(`u/${B}/v.mp4`));
  assert.equal((await S.getLibrary(kv, B)).length, 1);
  assert.equal((await S.getLibrary(kv, B))[0].used_at !== null, true);

  // ٧) الكرون مش بينشر لحساب B بسبب بيانات A
  const cron = await runAutopilot(env, new Date("2026-12-07T06:05:00Z"));
  console.log("runAutopilot =", JSON.stringify(cron));
  assert.ok(cron.uploaded <= 1);
});

test("الاحتفاظ يمسح بلوبات المنشور (قديم وجديد) ويسيب اللي لسه ما اترفعش", async () => {
  const kv = new FakeKV();
  const r2 = new FakeR2();
  const env = { KV: kv, VIDEOS: r2, DB: new FakeD1(), TOKEN_KEY };
  const oldItem = await S.addToLibrary(kv, "userC", { blob_key: "u/userC/old.mp4", title: "قديم" });
  const freshItem = await S.addToLibrary(kv, "userC", { blob_key: "u/userC/fresh.mp4", title: "جديد" });
  const unusedItem = await S.addToLibrary(kv, "userC", { blob_key: "u/userC/unused.mp4", title: "لسه ماتنشرش" });
  await r2.put(oldItem.blob_key, new Uint8Array([1]));
  await r2.put(freshItem.blob_key, new Uint8Array([2]));
  await r2.put(unusedItem.blob_key, new Uint8Array([3]));
  await S.markVideoUsed(kv, "userC", oldItem.id, new Date(Date.now() - 40 * 86400000).toISOString());
  await S.markVideoUsed(kv, "userC", freshItem.id, new Date(Date.now() - 1 * 86400000).toISOString());

  const sweep = await S.retentionSweep(env, new Date());
  console.log("retentionSweep (userC) =", JSON.stringify(sweep));
  console.log("R2 deleted (userC) =", JSON.stringify(r2.deleted));
  console.log("library (userC) =", JSON.stringify((await S.getLibrary(kv, "userC")).map(v => v.title)));
  assert.deepEqual(r2.deleted.sort(), ["u/userC/fresh.mp4", "u/userC/old.mp4"]);
  assert.deepEqual((await S.getLibrary(kv, "userC")).map(v => v.title).sort(), ["جديد", "قديم", "لسه ماتنشرش"].sort());
});
