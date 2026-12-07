/*
 * الخمس قواعد: كل قاعدة ليها اختبار بيسقط لو القاعدة اتشالت.
 *  ١) الرفع مقفول افتراضيًا + مفتاح تشغيل لكل حساب
 *  ٢) موافقة نشر مكتوبة (قناة + عدد + ظهور + تاريخ) وبوابة عليها
 *  ٣) مفتاح إيقاف واحد بيوقف الكل قبل أي حجز سلوت
 *  ٤) أول ٣ رفعات unlisted حتى لو الموافقة public
 *  ٥) سجل بمعرّف الفيديو والوقت والظهور ومعرّف الموافقة + صفوف تخطي بسبابها
 */
import test from "node:test";
import assert from "node:assert/strict";
import { runAutopilot } from "../src/autopilot/routes.mjs";
import { seal, randomKeyB64url } from "../src/autopilot/tokens.mjs";
import * as S from "../src/autopilot/store.mjs";
import * as C from "../src/autopilot/consent.mjs";
import { buildVideoBody } from "../src/autopilot/youtube.mjs";
import { FakeD1 } from "./helpers/fake-d1.mjs";

const SLOT_NOW = new Date("2026-12-07T06:05:00.000Z"); // 08:05 القاهرة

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
    calls.push({ url: String(url), method: opts.method, body: opts.body });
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
      return new Response(JSON.stringify({ id: "vid-1", status: { uploadStatus: "uploaded", privacyStatus: "unlisted" } }), { status: 200 });
    }
    throw new Error(`unexpected call ${opts.method} ${url}`);
  };
  return { impl, calls };
}

async function setup({ consent = true, autopilot = true, visibility = "private", enabled = true } = {}) {
  VIDEOS.store.clear();
  const kv = new FakeKV();
  const tokenKey = randomKeyB64url();
  await S.saveSettings(kv, "u1", { enabled, per_day: 3, start_hour: 8, tz: "Africa/Cairo" }, null);
  await S.saveConnection(kv, "u1", {
    platform: "youtube", channel_id: "c1", channel_title: "قناة تجريبية",
    refresh_token: await seal(tokenKey, "refresh-token"), status: "connected",
  });
  await S.addToLibrary(kv, "u1", { blob_key: "u/u1/a.mp4", title: "فيديو ١", caption: "وصف", hashtags: "#quran" });
  VIDEOS.store.set("u/u1/a.mp4", new Uint8Array([1, 2, 3, 4]).buffer);
  if (consent) await C.setPublishConsent(kv, "u1", { channel_title: "قناة تجريبية", per_day: 3, visibility, now: SLOT_NOW });
  if (autopilot) await kv.put(C.C.autopilot("u1"), "1");
  const env = {
    KV: kv, VIDEOS, DB: new FakeD1(), GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "sec",
    TOKEN_KEY: tokenKey, FIREBASE_PROJECT_ID: "p", UPLOAD_PROJECT_ID: "p",
  };
  return { kv, env };
}

/* ---------- ١) مقفول افتراضيًا ---------- */

test("مفيش مفتاح تشغيل للحساب = مفيش رفع، والسبب متسجل", async () => {
  const { kv, env } = await setup({ autopilot: false });
  const g = googleFetch();
  const run = await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  const log = await C.readUploadLog(kv, "u1");
  console.log("run =", JSON.stringify(run), "| log =", JSON.stringify(log));
  assert.equal(run.uploaded, 0);
  assert.equal(g.calls.filter(c => c.method === "PUT").length, 0);
  assert.equal(log[0].skipped, true);
  assert.equal(log[0].reason, "autopilot_off");
});

test("setAutopilotSwitch بيرفض التشغيل من غير موافقة نشر", async () => {
  const { kv } = await setup({ consent: false, autopilot: false });
  const out = await C.setAutopilotSwitch(kv, "u1", true);
  console.log("switch =", JSON.stringify(out));
  assert.equal(out.ok, false);
  assert.equal(out.reason, "consent_required");
  assert.equal(await C.readAutopilotSwitch(kv, "u1"), false);
});

/* ---------- ٢) موافقة النشر ---------- */

test("من غير موافقة نشر: تخطي بسبب consent_required + إشعار إجراء مش خطأ", async () => {
  const { kv, env } = await setup({ consent: false });
  await kv.put(C.C.autopilot("u1"), "1"); // مفتاح تشغيل من غير موافقة (حالة قديمة)
  const g = googleFetch();
  const run = await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  const log = await C.readUploadLog(kv, "u1");
  const notifs = await S.getNotifications(kv, "u1");
  console.log("run =", JSON.stringify(run), "| log =", JSON.stringify(log), "| notifs =", JSON.stringify(notifs.map(n => ({ kind: n.kind, needs: n.needs, text: n.text }))));
  assert.equal(run.uploaded, 0);
  assert.equal(log[0].reason, "consent_required");
  const action = notifs.find(n => n.kind === "action_required");
  assert.ok(action, "فيه إشعار action_required");
  assert.equal(action.needs, "publish_consent");
  assert.match(action.text, /موافقة نشر/);
  assert.ok(!notifs.some(n => n.kind === "failed"), "مش إشعار فشل");
});

test("الموافقة بتتخزن بنصها وتاريخها وبترفض قيم غلط", async () => {
  const kv = new FakeKV();
  const bad = await C.setPublishConsent(kv, "u1", { channel_title: "", per_day: 3, visibility: "private" });
  assert.equal(bad.ok, false);
  const bad2 = await C.setPublishConsent(kv, "u1", { channel_title: "ق", per_day: 5, visibility: "private" });
  assert.equal(bad2.ok, false);
  const bad3 = await C.setPublishConsent(kv, "u1", { channel_title: "ق", per_day: 2, visibility: "secret" });
  assert.equal(bad3.ok, false);
  const good = await C.setPublishConsent(kv, "u1", { channel_title: "قناة", per_day: 2, visibility: "unlisted", now: SLOT_NOW });
  console.log("consent =", JSON.stringify(good));
  assert.equal(good.ok, true);
  assert.equal(good.consent.at, SLOT_NOW.toISOString());
  assert.match(good.consent.text, /قناة/);
});

/* ---------- ٣) مفتاح الإيقاف ---------- */

test("مفتاح الإيقاف بيوقف الكل قبل أي حجز سلوت", async () => {
  const { kv, env } = await setup({ visibility: "private" });
  await C.setKillSwitch(kv, true, { now: SLOT_NOW, by: "u1" });
  const g = googleFetch();
  const run = await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  const log = await C.readUploadLog(kv, "u1");
  const slot = await S.getSlot(kv, "u1", "2026-12-07T08");
  console.log("run =", JSON.stringify(run), "| log =", JSON.stringify(log), "| slot =", JSON.stringify(slot));
  assert.equal(run.uploaded, 0);
  assert.equal(g.calls.length, 0, "مفيش أي نداء ليوتيوب");
  assert.equal(log[0].reason, "kill_switch");
  assert.ok(!slot || !slot.state, "مفيش سلوت اتحجز ولا اتعلّم");

  // نفكّ القفل: نفس المدخلات بترفع، فالقفل هو اللي كان بيمنع
  await C.setKillSwitch(kv, false, { now: SLOT_NOW, by: "u1" });
  const run2 = await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  console.log("run after unlock =", JSON.stringify(run2));
  assert.equal(run2.uploaded, 1);
});

/* ---------- ٤) أول ٣ رفعات unlisted ---------- */

test("أول ٣ رفعات unlisted حتى لو الموافقة public", async () => {
  const consent = { channel_title: "ق", per_day: 3, visibility: "public", at: SLOT_NOW.toISOString() };
  console.log("visibilityFor 0/1/2/3 =", [0, 1, 2, 3].map(n => C.visibilityFor(consent, n)));
  assert.equal(C.visibilityFor(consent, 0), "unlisted");
  assert.equal(C.visibilityFor(consent, 1), "unlisted");
  assert.equal(C.visibilityFor(consent, 2), "unlisted");
  assert.equal(C.visibilityFor(consent, 3), "public");
  assert.equal(C.visibilityFor({ ...consent, visibility: "private" }, 0), "private");
});

test("الرفعة الأولى فعليًا بتتبعت unlisted، والجدولة بتتشال معاها", async () => {
  const { kv, env } = await setup({ visibility: "public" });
  const g = googleFetch();
  const run = await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  // الميتاداتا بتروح في POST بدء الجلسة، والـPUT بيشيل البايتس
  const init = g.calls.find(c => c.method === "POST" && String(c.url).includes("/upload/youtube/v3/videos"));
  const body = JSON.parse(init.body);
  const log = await C.readUploadLog(kv, "u1");
  console.log("run =", JSON.stringify(run), "| privacyStatus =", body.status.privacyStatus, "| publishAt =", body.status.publishAt, "| log[0] =", JSON.stringify(log[0]));
  assert.equal(body.status.privacyStatus, "unlisted");
  assert.equal(body.status.publishAt, undefined, "مفيش جدولة على unlisted");
  assert.equal(log[0].visibility, "unlisted");
});

/* ---------- ٥) السجل ---------- */

test("السجل بيربط الفيديو بالوقت والظهور ومعرّف الموافقة", async () => {
  const { kv, env } = await setup({ visibility: "private" });
  const g = googleFetch();
  await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  const log = await C.readUploadLog(kv, "u1");
  const consent = await C.getPublishConsent(kv, "u1");
  const expected = await C.consentId(consent);
  console.log("log[0] =", JSON.stringify(log[0]), "| consent_id expected =", expected);
  assert.equal(log[0].video_id, "vid-1");
  assert.equal(log[0].visibility, "private");
  assert.equal(log[0].slot, "2026-12-07T08");
  assert.equal(log[0].consent_id, expected);
  assert.ok(log[0].at);
});

test("تغيير الموافقة بيغيّر معرّفها، فالسجل بيثبت الرفعة كانت تحت أنهي نص", async () => {
  const kv = new FakeKV();
  const a = await C.setPublishConsent(kv, "u1", { channel_title: "ق", per_day: 1, visibility: "private", now: SLOT_NOW });
  const idA = await C.consentId(a.consent);
  const b = await C.setPublishConsent(kv, "u1", { channel_title: "ق", per_day: 3, visibility: "private", now: new Date(SLOT_NOW.getTime() + 60000) });
  const idB = await C.consentId(b.consent);
  console.log("idA =", idA, "| idB =", idB);
  assert.ok(idA && idB);
  assert.notEqual(idA, idB);
});

test("buildVideoBody بيحترم الظهور وبيسيب publishAt للـprivate بس", () => {
  const pub = buildVideoBody({ title: "ت", visibility: "unlisted", publishAt: SLOT_NOW });
  const priv = buildVideoBody({ title: "ت", visibility: "private", publishAt: SLOT_NOW });
  console.log("unlisted status =", JSON.stringify(pub.status), "| private status =", JSON.stringify(priv.status));
  assert.equal(pub.status.privacyStatus, "unlisted");
  assert.equal(pub.status.publishAt, undefined);
  assert.equal(priv.status.privacyStatus, "private");
  assert.ok(priv.status.publishAt);
});

/* ---------- تمييز أسباب التخطي في السجل ---------- */

test("مكتبة فيها فيديو + مفيش موافقة: صف تخطي فيه معرّف الفيديو والسبب", async () => {
  const { kv, env } = await setup({ consent: false });
  await kv.put(C.C.autopilot("u1"), "1");
  const g = googleFetch();
  await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  const log = await C.readUploadLog(kv, "u1");
  console.log("log[0] =", JSON.stringify(log[0]));
  assert.equal(log[0].skipped, true);
  assert.equal(log[0].reason, "consent_required");
  assert.ok(log[0].video_id, "الصف بيقول أنهي فيديو كان جاهز");
  assert.equal(log[0].slot, "2026-12-07T08");
});

test("مكتبة فاضية: صف تخطي بسبب empty_library مختلف عن الرفض", async () => {
  const { kv, env } = await setup();
  const lib = await S.getLibrary(kv, "u1");
  for (const v of lib) await S.markVideoUsed(kv, "u1", v.id, SLOT_NOW.toISOString(), {});
  const g = googleFetch();
  const run = await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  const log = await C.readUploadLog(kv, "u1");
  console.log("run =", JSON.stringify(run), "| log[0] =", JSON.stringify(log[0]));
  assert.equal(run.uploaded, 0);
  assert.equal(log[0].reason, "empty_library");
  assert.equal(log[0].video_id, null);
});
