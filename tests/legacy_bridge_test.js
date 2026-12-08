/* الجسر بين /account والمولّد: السجل القديم ap:<uid> هو اللي بيتكتب، والسلوتات
 * بتتوزّع على per_day، والمكتبة الأول (الوركر ينشر) وإلا المولّد يولّد. */
const crypto = require("node:crypto");

let pass = 0;
const fails = [];
const ok = (cond, name, extra) => (cond ? pass++ : fails.push(name + (extra ? " :: " + extra : "")));

class FakeKV {
  constructor(init = {}) { this.map = new Map(Object.entries(init)); this.puts = []; }
  async get(k, type) { const v = this.map.get(k); if (v === undefined) return null; return type === "json" ? JSON.parse(v) : v; }
  async put(k, v) { this.puts.push(k); this.map.set(k, v); }
  async list({ prefix = "", limit = 1000 } = {}) {
    return { keys: [...this.map.keys()].filter((k) => k.startsWith(prefix)).slice(0, limit).map((name) => ({ name })), list_complete: true };
  }
}

const RAW_KEY = crypto.randomBytes(32);
const KEY_B64 = RAW_KEY.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const SECRET = "s".repeat(32);
const env = (kv) => ({ KV: kv, CRON_SECRET: SECRET, TOKEN_ENC_KEY: KEY_B64, GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "csec" });
const get = (auth = SECRET) => new Request("https://quranreels.chatora.us.ci/api/cron/due", { headers: { authorization: "Bearer " + auth } });
const post = (payload) =>
  new Request("https://quranreels.chatora.us.ci/api/cron/done", {
    method: "POST",
    headers: { authorization: "Bearer " + SECRET, "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
const AT_9 = new Date("2026-12-08T09:00:00+02:00");
const AT_17 = new Date("2026-12-08T17:00:00+02:00");

(async () => {
  const { handleCronApi } = await import("../src/cron_api.mjs");
  const L = await import("../src/autopilot/legacy.mjs");

  const n = L.normalizeLegacy({ enabled: true }, "uid1");
  ok(n.template && n.template.content_mode === "mix" && n.template.privacy === "private", "قالب افتراضي", JSON.stringify(n.template));
  ok(n.per_day === 3 && n.start_hour === 8, "٣ في اليوم من ٨", `${n.per_day}/${n.start_hour}`);
  ok(JSON.stringify(L.slotHours(3, 8)) === "[8,16,0]", "سلوتات ٣/يوم", JSON.stringify(L.slotHours(3, 8)));
  ok(JSON.stringify(L.slotHours(2, 8)) === "[8,20]", "سلوتات ٢/يوم", JSON.stringify(L.slotHours(2, 8)));

  let kv = new FakeKV({ "ap:uid1": JSON.stringify({ enabled: true, template: { content_mode: "famous" } }) });
  let r = await handleCronApi(get(), env(kv), "/api/cron/due", { now: AT_9 });
  let j = await r.json();
  ok(j.due.length === 1 && j.due[0].slot === "2026-12-08T08", "سلوت ٠٨ مستحق", JSON.stringify(j.due));
  ok(j.due[0].template && j.due[0].template.content_mode === "famous", "القالب اللي المستخدم اختاره بيوصل للمولّد", JSON.stringify(j.due[0].template));

  r = await handleCronApi(post({ uid: "uid1", ok: true, video_id: "vid0000001" }), env(kv), "/api/cron/done", { now: AT_9 });
  let rec = JSON.parse(kv.map.get("ap:uid1"));
  ok(rec.slots && rec.slots.day === "2026-12-08" && rec.slots.hours.includes(8), "السلوت اتسجل", JSON.stringify(rec.slots));
  ok(!rec.last_day, "اليوم مش مخلص (٣ سلوتات)");
  ok(rec.last_video === "vid0000001" && rec.last_status === "ok", "آخر فيديو اتسجل");

  r = await handleCronApi(get(), env(kv), "/api/cron/due", { now: AT_17 });
  j = await r.json();
  ok(j.due.length === 1 && j.due[0].slot === "2026-12-08T16", "سلوت ١٦ مستحق بعد ٠٨", JSON.stringify(j.due));

  kv = new FakeKV({ "ap:uid1": JSON.stringify({ enabled: true }), "ap:lib:uid1": JSON.stringify([{ blob_key: "b", title: "t" }]) });
  j = await (await handleCronApi(get(), env(kv), "/api/cron/due", { now: AT_9 })).json();
  ok(j.due.length === 0, "مكتبة فيها فيديو: المولّد بيسيبها للوركر", JSON.stringify(j.due));
  ok(kv.puts.length === 0, "مفيش كتابة لما بيتخطى");

  kv = new FakeKV({ "ap:uid1": JSON.stringify({ enabled: true }), "ap:slots:uid1:2026-12-08": JSON.stringify({ "08": { state: "uploaded" } }) });
  j = await (await handleCronApi(get(), env(kv), "/api/cron/due", { now: AT_9 })).json();
  ok(j.due.length === 0, "سلوت الوركر مكررش", JSON.stringify(j.due));
  j = await (await handleCronApi(get(), env(kv), "/api/cron/due", { now: AT_17 })).json();
  ok(j.due.length === 1 && j.due[0].slot === "2026-12-08T16", "١٦ لسه مستحق", JSON.stringify(j.due));

  kv = new FakeKV({ "ap:uid1": JSON.stringify({ enabled: true }) });
  await handleCronApi(get(), env(kv), "/api/cron/due", { now: AT_9 });
  await handleCronApi(post({ uid: "uid1", ok: false, error: "render failed" }), env(kv), "/api/cron/done", { now: AT_9 });
  rec = JSON.parse(kv.map.get("ap:uid1"));
  ok(!(rec.pending || []).length, "الـclaim اتفك بعد الفشل", JSON.stringify(rec.pending));
  ok(!(rec.slots && (rec.slots.hours || []).includes(8)), "السلوت ما اتقفلش", JSON.stringify(rec.slots));

  kv = new FakeKV({ "ap:uid2": JSON.stringify({ enabled: true, per_day: 2, start_hour: 8 }) });
  j = await (await handleCronApi(get(), env(kv), "/api/cron/due", { now: AT_9 })).json();
  ok(j.due.length === 1 && j.due[0].slot === "2026-12-08T08", "٢/يوم: ٠٨", JSON.stringify(j.due));
  j = await (await handleCronApi(get(), env(kv), "/api/cron/due", { now: AT_17 })).json();
  ok(j.due.length === 0, "٢/يوم: ٢٠ لسه مجاش", JSON.stringify(j.due));

  console.log(`legacy_bridge: ${pass} passed, ${fails.length} failed`);
  for (const f of fails) console.error("  FAIL " + f);
  process.exit(fails.length ? 1 : 0);
})();
