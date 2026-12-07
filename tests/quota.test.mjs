import test from "node:test";
import assert from "node:assert/strict";
import { reserveUpload, releaseUpload, readUsage, readMinuteUsage, quotaDayKey, DAILY_UPLOAD_CAP, MINUTE_UPLOAD_CAP, SAFETY_MARGIN, MAX_ACCOUNTS_PER_PROJECT } from "../src/autopilot/quota.mjs";

class FakeKV {
  constructor() { this.map = new Map(); }
  async get(k) { return this.map.has(k) ? this.map.get(k) : null; }
  async put(k, v) { this.map.set(k, String(v)); }
}

test("the counter follows the Pacific day, not the user's day", () => {
  // 2026-12-08 07:59 UTC = 2026-12-07 23:59 in Los Angeles
  assert.equal(quotaDayKey(new Date("2026-12-08T07:59:00Z")), "2026-12-07");
  // 2026-12-08 08:00 UTC = 2026-12-08 00:00 in Los Angeles
  assert.equal(quotaDayKey(new Date("2026-12-08T08:00:00Z")), "2026-12-08");
});

test("uploads stop at the cap minus the safety margin", async () => {
  // الأرقام دي مكتوبة صريحة عشان الاختبار مايعديش لو الهامش اتشال أو اتغيّر
  assert.equal(DAILY_UPLOAD_CAP, 100, "حد يوتيوب اليومي للمشروع");
  assert.equal(SAFETY_MARGIN, 5, "الهامش ٥ قبل الحد الصلب");
  const kv = new FakeKV();
  const now = new Date("2026-12-07T12:00:00Z");
  // ٩٤ مستخدمة → الرفعة الـ٩٥ هي آخر واحدة مسموحة
  await kv.put(`ap:quota:unset:${quotaDayKey(now)}`, "94");
  const last = await reserveUpload(kv, now);
  console.log("reserve #95 =", JSON.stringify(last));
  assert.equal(last.ok, true);
  assert.equal(last.used, 95);
  // الـ٩٦ مرفوضة، والعدّاد بيفضل ٩٥
  const blocked = await reserveUpload(kv, now);
  console.log("reserve #96 =", JSON.stringify(blocked));
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "day");
  assert.equal(blocked.ceiling, 95);
  assert.equal(await readUsage(kv, now), 95);
  assert.equal(await kv.get(`ap:quota:unset:${quotaDayKey(now)}`), "95", "العدّاد ماعدّاش ٩٥");
});

test("a released reservation frees the slot again", async () => {
  const kv = new FakeKV();
  const now = new Date("2026-12-07T12:00:00Z");
  await reserveUpload(kv, now);
  await reserveUpload(kv, now);
  assert.equal(await readUsage(kv, now), 2);
  await releaseUpload(kv, now);
  assert.equal(await readUsage(kv, now), 1);
  await releaseUpload(kv, now);
  await releaseUpload(kv, now);
  assert.equal(await readUsage(kv, now), 0);
});

test("a new Pacific day starts from zero", async () => {
  const kv = new FakeKV();
  const day1 = new Date("2026-12-07T12:00:00Z");
  const day2 = new Date("2026-12-08T12:00:00Z");
  await reserveUpload(kv, day1);
  await reserveUpload(kv, day1);
  assert.equal(await readUsage(kv, day1), 2);
  assert.equal(await readUsage(kv, day2), 0);
});

test("العدّاد لكل مشروع: حسابين على مشروعين مختلفين ماياكلوش من بعض", async () => {
  const kv = new FakeKV();
  const now = new Date("2026-12-07T12:00:00Z");
  await reserveUpload(kv, now, { projectId: "proj-a" });
  await reserveUpload(kv, now, { projectId: "proj-a" });
  await reserveUpload(kv, now, { projectId: "proj-b" });
  console.log("proj-a =", await readUsage(kv, now, { projectId: "proj-a" }), "| proj-b =", await readUsage(kv, now, { projectId: "proj-b" }));
  assert.equal(await readUsage(kv, now, { projectId: "proj-a" }), 2);
  assert.equal(await readUsage(kv, now, { projectId: "proj-b" }), 1);
});

test("سقف الدقيقة: ١٠٠ في الدقيقة يتوقف عندها حتى لو اليوم فاضي", async () => {
  const kv = new FakeKV();
  const now = new Date("2026-12-07T12:00:00Z");
  // سقف اليوم هنا مرفوع عشان نعزل سقف الدقيقة (سقف اليوم ٩٥ أقل من ١٠٠ أصلاً)
  for (let i = 0; i < MINUTE_UPLOAD_CAP; i++) {
    const r = await reserveUpload(kv, now, { projectId: "p", cap: 1000 });
    assert.equal(r.ok, true);
  }
  const blocked = await reserveUpload(kv, now, { projectId: "p", cap: 1000 });
  console.log("blocked =", JSON.stringify(blocked));
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "minute");
  assert.equal(await readMinuteUsage(kv, now, { projectId: "p" }), MINUTE_UPLOAD_CAP);
  // بعد ما الدقيقة تعدي بيرجع يشتغل
  const later = new Date("2026-12-07T12:01:30Z");
  assert.equal((await reserveUpload(kv, later, { projectId: "p", cap: 1000 })).ok, true);
});

test("التحرير بينزّل عدّاد اليوم والدقيقة", async () => {
  const kv = new FakeKV();
  const now = new Date("2026-12-07T12:00:00Z");
  await reserveUpload(kv, now, { projectId: "p" });
  await releaseUpload(kv, now, { projectId: "p" });
  assert.equal(await readUsage(kv, now, { projectId: "p" }), 0);
  assert.equal(await readMinuteUsage(kv, now, { projectId: "p" }), 0);
});

test("سقف التصميم ٣٣ حساب لكل مشروع = ١٠٠ ÷ ٣", () => {
  console.log("MAX_ACCOUNTS_PER_PROJECT =", MAX_ACCOUNTS_PER_PROJECT);
  assert.equal(MAX_ACCOUNTS_PER_PROJECT, 33);
  assert.ok(MAX_ACCOUNTS_PER_PROJECT * 3 <= DAILY_UPLOAD_CAP);
  assert.ok((MAX_ACCOUNTS_PER_PROJECT + 1) * 3 > DAILY_UPLOAD_CAP);
});
