/* اختبار توافق /api/cron/* القديم (src/cron_api.mjs).
 * أهم حالة هنا: مفاتيح الموديل الجديد تحت نفس البادئة ap: لازم تتخطى من غير قراءة
 * ولا كتابة، وإلا سجلات الإعدادات هتتقري كسجلات أتمتة قديمة وتتكتب تاني بشكل غلط. */
const crypto = require("node:crypto");

let pass = 0;
const fails = [];
function ok(cond, name, extra) {
  if (cond) pass++;
  else fails.push(name + (extra ? " :: " + extra : ""));
}

class FakeKV {
  constructor(init = {}) {
    this.map = new Map(Object.entries(init));
    this.puts = [];
    this.gets = [];
  }
  async get(k, type) {
    this.gets.push(k);
    const v = this.map.get(k);
    if (v === undefined) return null;
    return type === "json" ? JSON.parse(v) : v;
  }
  async put(k, v) {
    this.puts.push(k);
    this.map.set(k, v);
  }
  async list({ prefix = "", limit = 1000 } = {}) {
    const keys = [...this.map.keys()].filter((k) => k.startsWith(prefix)).slice(0, limit).map((name) => ({ name }));
    return { keys, list_complete: true };
  }
}

const RAW_KEY = crypto.randomBytes(32);
const KEY_B64 = RAW_KEY.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const enc = new TextEncoder();
function b64uEnc(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function seal(text) {
  const key = await crypto.webcrypto.subtle.importKey("raw", RAW_KEY, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.randomBytes(12);
  const ct = await crypto.webcrypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(text));
  return b64uEnc(iv) + "." + b64uEnc(ct);
}

const SECRET = "s".repeat(32);
const env = (kv, extra = {}) => ({ KV: kv, CRON_SECRET: SECRET, TOKEN_ENC_KEY: KEY_B64, GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "csec", ...extra });
const req = (method, auth) =>
  new Request("https://quranreels.chatora.us.ci/api/cron/due", {
    method,
    headers: auth ? { authorization: "Bearer " + auth } : {},
    body: method === "POST" ? "{}" : undefined,
  });
const post = (auth, payload) =>
  new Request("https://quranreels.chatora.us.ci/api/cron/x", {
    method: "POST",
    headers: auth ? { authorization: "Bearer " + auth, "content-type": "application/json" } : {},
    body: JSON.stringify(payload || {}),
  });
const AT_9AM = new Date("2026-12-08T09:00:00+02:00"); // القاهرة 09:00 — بعد البوابة
const AT_5AM = new Date("2026-12-08T05:00:00+02:00"); // القاهرة 05:00 — قبل البوابة

const NEW_MODEL = {
  "ap:index": JSON.stringify(["uid-legacy"]),
  "ap:users": JSON.stringify(["uid-legacy"]),
  "ap:set:uid-legacy": JSON.stringify({ enabled: true, tz: "Africa/Cairo", slots_per_day: 3 }),
  "ap:lib:uid-legacy": JSON.stringify([{ blob_key: "vid:uid-legacy/a.mp4", title: "t", used_at: "2026-12-07T08:00:00Z" }]),
  "ap:slots:uid-legacy:2026-12-08": JSON.stringify({ "08": { state: "uploaded" } }),
  "ap:notif:uid-legacy": JSON.stringify([{ kind: "x" }]),
};
const LEGACY = { enabled: true, template: { content_mode: "mix" }, settings_revision: 3 };

(async () => {
  const { handleCronApi } = await import("../src/cron_api.mjs");

  /* 1) مسار تاني بيرجع null عشان الوركر يكمل طبيعي */
  ok((await handleCronApi(req("GET", SECRET), env(new FakeKV()), "/api/autopilot")) === null, "غير /api/cron/ بيرجع null");

  /* 2) المصادقة */
  let kv = new FakeKV({ "ap:uid-legacy": JSON.stringify(LEGACY) });
  let r = await handleCronApi(req("GET"), env(kv), "/api/cron/due", { now: AT_9AM });
  ok(r.status === 401, "بدون توكن 401", String(r.status));
  r = await handleCronApi(req("GET", "wrong-secret-wrong-secret-xx"), env(kv), "/api/cron/due", { now: AT_9AM });
  ok(r.status === 401, "توكن غلط 401", String(r.status));
  r = await handleCronApi(req("GET", SECRET), env(kv, { CRON_SECRET: "short" }), "/api/cron/due", { now: AT_9AM });
  ok(r.status === 401, "سر قصير 401", String(r.status));
  r = await handleCronApi(req("GET", SECRET), { CRON_SECRET: SECRET }, "/api/cron/due", { now: AT_9AM });
  ok(r.status === 503, "بدون KV 503", String(r.status));

  /* 3) البوابة الزمنية: قبل 07:15 القاهرة مفيش سلوتات ومفيش كتابة */
  kv = new FakeKV({ "ap:uid-legacy": JSON.stringify(LEGACY) });
  r = await handleCronApi(req("GET", SECRET), env(kv), "/api/cron/due", { now: AT_5AM });
  let j = await r.json();
  ok(r.status === 200 && j.due.length === 0, "قبل البوابة: 0 مستحق", JSON.stringify(j));
  ok(kv.puts.length === 0, "قبل البوابة: مفيش كتابة", kv.puts.join(","));

  /* 4) بعد البوابة: السجل القديم المستحق بيتاخد ويتعمل له claim */
  kv = new FakeKV({ "ap:uid-legacy": JSON.stringify(LEGACY) });
  r = await handleCronApi(req("GET", SECRET), env(kv), "/api/cron/due", { now: AT_9AM });
  j = await r.json();
  ok(r.status === 200 && j.due.length === 1 && j.due[0].uid === "uid-legacy", "سجل قديم مستحق", JSON.stringify(j));
  const claimed = JSON.parse(kv.map.get("ap:uid-legacy"));
  ok(claimed.claim_until > AT_9AM.getTime(), "claim_until اتكتب");

  /* 5) سجل متعطّل / خلص النهاردة / محجوز / عدّى ٣ محاولات — كله يتخطى */
  for (const [label, rec] of [
    ["متعطّل", { ...LEGACY, enabled: false }],
    ["خلص النهاردة", { ...LEGACY, last_day: "2026-12-08" }],
    ["محجوز", { ...LEGACY, claim_until: AT_9AM.getTime() + 60e3 }],
    ["٣ محاولات", { ...LEGACY, attempts: 3, attempt_day: "2026-12-08" }],
  ]) {
    kv = new FakeKV({ "ap:uid-legacy": JSON.stringify(rec) });
    r = await handleCronApi(req("GET", SECRET), env(kv), "/api/cron/due", { now: AT_9AM });
    j = await r.json();
    ok(j.due.length === 0 && kv.puts.length === 0, "بيتخطى: " + label, JSON.stringify(j));
  }

  /* 6) الخطر الأساسي: مفاتيح الموديل الجديد تحت ap: لازم تتخطى من غير لمس.
     الاستثناء الوحيد: ap:lib:<uid> وap:slots:<uid>:<day> بيتقروا للقراءة بس عشان
     ترتيب «المكتبة الأول، وإلا توليد» — ومفيش أي كتابة عليهم من المسار ده. */
  const snapshot = JSON.stringify(NEW_MODEL);
  kv = new FakeKV({ ...NEW_MODEL });
  r = await handleCronApi(req("GET", SECRET), env(kv), "/api/cron/due", { now: AT_9AM });
  j = await r.json();
  ok(j.due.length === 0, "مفاتيح الموديل الجديد مش سلوتات", JSON.stringify(j));
  ok(kv.puts.length === 0, "مفيش كتابة على الموديل الجديد", kv.puts.join(","));
  ok(JSON.stringify(Object.fromEntries(kv.map)) === snapshot, "سجلات الموديل الجديد زي ما هي");
  /* ap:index وap:users بيقروا (مش بيتكتبوا) لأنهم مش فيهم نقطتين زيادة — القراءة آمنة،
     المهم إن مفيش كتابة عليهم ولا على أي مفتاح من مفاتيح الموديل الجديد. */
  ok(!kv.gets.some((k) => /^ap:(set|lib|slots|notif):/.test(k)), "مفيش قراءة لمفاتيح فيها نقطتين", kv.gets.join(","));

  /* 7) خليط: قديم + جديد في نفس الـKV — القديم بس اللي بيطلع */
  kv = new FakeKV({ ...NEW_MODEL, "ap:uid-legacy": JSON.stringify(LEGACY), "ap:uid-fresh": JSON.stringify(LEGACY) });
  r = await handleCronApi(req("GET", SECRET), env(kv), "/api/cron/due", { now: AT_9AM });
  j = await r.json();
  /* uid-legacy عنده سلوت ٠٨ متسجّل في الموديل الجديد (الوركر نشره)، فمش مستحق للمولّد. */
  ok(j.due.length === 1 && j.due[0].uid === "uid-fresh", "خليط: القديم بس ومن غير تكرار", JSON.stringify(j));
  for (const k of Object.keys(NEW_MODEL)) ok(kv.map.get(k) === NEW_MODEL[k], "مفتاح جديد متغيّرش: " + k);

  /* 8) done: نجاح ورسوب */
  kv = new FakeKV({ "ap:uid-legacy": JSON.stringify({ ...LEGACY, claim_until: Date.now() + 60e3 }) });
  r = await handleCronApi(post(SECRET, { uid: "uid-legacy", ok: true, video_id: "abc123XYZ" }), env(kv), "/api/cron/done", { now: AT_9AM });
  let rec = JSON.parse(kv.map.get("ap:uid-legacy"));
  ok(r.status === 200 && rec.last_day === "2026-12-08" && rec.last_video === "abc123XYZ" && rec.claim_until === 0, "done نجاح", JSON.stringify(rec));

  kv = new FakeKV({ "ap:uid-legacy": JSON.stringify({ ...LEGACY, attempts: 2, attempt_day: "2026-12-08" }) });
  r = await handleCronApi(post(SECRET, { uid: "uid-legacy", ok: false, error: "render failed" }), env(kv), "/api/cron/done", { now: AT_9AM });
  rec = JSON.parse(kv.map.get("ap:uid-legacy"));
  ok(r.status === 200 && rec.attempts === 3 && rec.last_status === "failed" && rec.last_day === "2026-12-08", "done فشل: ٣ محاولات وتعلّم اليوم", JSON.stringify(rec));

  /* 9) done على uid مش موجود أو مفتاح موديل جديد — مفيش كتابة */
  kv = new FakeKV({ "ap:set:uid-legacy": NEW_MODEL["ap:set:uid-legacy"] });
  r = await handleCronApi(post(SECRET, { uid: "set:uid-legacy", ok: true, video_id: "abc123XYZ" }), env(kv), "/api/cron/done", { now: AT_9AM });
  ok(r.status === 400, "uid فيه نقطتين 400", String(r.status));
  r = await handleCronApi(post(SECRET, { uid: "nobody", ok: true, video_id: "abc123XYZ" }), env(kv), "/api/cron/done", { now: AT_9AM });
  ok(r.status === 404 && kv.puts.length === 0, "uid مش موجود 404 من غير كتابة", String(r.status));

  /* 10) token: مش مفعّل 409، ومفيش قناة 404 */
  kv = new FakeKV({ "ap:uid-legacy": JSON.stringify({ ...LEGACY, enabled: false }) });
  r = await handleCronApi(post(SECRET, { uid: "uid-legacy" }), env(kv), "/api/cron/token", { now: AT_9AM });
  ok(r.status === 409, "token لمفعّلش 409", String(r.status));
  kv = new FakeKV({ "ap:uid-legacy": JSON.stringify(LEGACY) });
  r = await handleCronApi(post(SECRET, { uid: "uid-legacy" }), env(kv), "/api/cron/token", { now: AT_9AM });
  ok(r.status === 404, "token بدون قناة 404", String(r.status));

  /* 11) token: توكن صالح مخزّن + توكن منتهي بيتجدّد */
  const access = await seal("ya29.cached");
  const refresh = await seal("1//refresh");
  kv = new FakeKV({
    "ap:uid-legacy": JSON.stringify(LEGACY),
    "u:uid-legacy": JSON.stringify({ conns: [{ id: "c1", is_default: true, account_name: "قناة", access, refresh, expires_at: Date.now() + 600e3 }] }),
  });
  r = await handleCronApi(post(SECRET, { uid: "uid-legacy" }), env(kv), "/api/cron/token", { now: AT_9AM });
  j = await r.json();
  ok(r.status === 200 && j.access_token === "ya29.cached" && j.channel === "قناة", "token مخزّن", JSON.stringify(j));

  kv = new FakeKV({
    "ap:uid-legacy": JSON.stringify(LEGACY),
    "u:uid-legacy": JSON.stringify({ conns: [{ id: "c1", is_default: true, account_name: "قناة", access, refresh, expires_at: Date.now() - 1000 }] }),
  });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    ok(String(url) === "https://oauth2.googleapis.com/token", "refresh على TOKEN_URL", String(url));
    ok(/grant_type=refresh_token/.test(String(init.body)), "grant_type=refresh_token");
    return new Response(JSON.stringify({ access_token: "ya29.fresh", expires_in: 3600 }), { status: 200, headers: { "content-type": "application/json" } });
  };
  r = await handleCronApi(post(SECRET, { uid: "uid-legacy" }), env(kv), "/api/cron/token", { now: AT_9AM });
  j = await r.json();
  globalThis.fetch = realFetch;
  ok(r.status === 200 && j.access_token === "ya29.fresh", "token اتجدّد", JSON.stringify(j));
  const saved = JSON.parse(kv.map.get("u:uid-legacy"));
  ok(saved.conns[0].expires_at > Date.now(), "التوكن الجديد اتخزن مشفّر مع صلاحية");

  /* 12) مسار مش معروف + method غلط */
  kv = new FakeKV({ "ap:uid-legacy": JSON.stringify(LEGACY) });
  r = await handleCronApi(post(SECRET, { uid: "uid-legacy" }), env(kv), "/api/cron/nope", { now: AT_9AM });
  ok(r.status === 404, "مسار مش معروف 404", String(r.status));
  r = await handleCronApi(post(SECRET, {}), env(kv), "/api/cron/due", { now: AT_9AM });
  ok(r.status === 400, "POST على due بدون uid 400 (نفس سلوك المسار القديم)", String(r.status));
  r = await handleCronApi(req("GET", SECRET), env(kv), "/api/cron/token", { now: AT_9AM });
  ok(r.status === 405, "GET على token 405", String(r.status));

  console.log(`cron_api_compat: ${pass} passed, ${fails.length} failed`);
  for (const f of fails) console.error("  FAIL " + f);
  process.exit(fails.length ? 1 : 0);
})();
