/*
 * قفل السلوت على D1: `INSERT … ON CONFLICT … WHERE at < stale` جملة واحدة،
 * و`meta.changes` هي اللي بتقول مين كسب. ده الضمان الصلب اللي R2 كانت بتديه.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { claimSlot, releaseSlotClaim, LEASE_TTL_MS, CLAIM_SCHEMA } from "../src/autopilot/store.mjs";
import { FakeD1 } from "./helpers/fake-d1.mjs";

test("حجزين على نفس السلوت: واحد بس بينجح", async () => {
  const env = { DB: new FakeD1() };
  const [a, b] = await Promise.all([claimSlot(env, "u1", "2026-12-07T08"), claimSlot(env, "u1", "2026-12-07T08")]);
  console.log("A =", JSON.stringify(a), "| B =", JSON.stringify(b));
  assert.equal([a, b].filter(x => x.claimed).length, 1);
  assert.equal([a, b].filter(x => !x.claimed)[0].reason, "held");
  assert.equal(env.DB.claims.size, 1);
});

test("سلوتين مختلفين لمستخدم واحد: الاتنين بينجحوا", async () => {
  const env = { DB: new FakeD1() };
  assert.equal((await claimSlot(env, "u1", "2026-12-07T08")).claimed, true);
  assert.equal((await claimSlot(env, "u1", "2026-12-07T16")).claimed, true);
  assert.equal(env.DB.claims.size, 2);
});

test("نفس السلوت لمستخدمين مختلفين: مايتعارضوش", async () => {
  const env = { DB: new FakeD1() };
  assert.equal((await claimSlot(env, "u1", "2026-12-07T08")).claimed, true);
  assert.equal((await claimSlot(env, "u2", "2026-12-07T08")).claimed, true);
});

test("قفل قديم (أكبر من ٣٠ دقيقة) بيتسترجَع، والجديد لأ", async () => {
  const env = { DB: new FakeD1() };
  const t0 = Date.parse("2026-12-07T06:00:00Z");
  const first = await claimSlot(env, "u1", "s", { nowMs: t0 });
  assert.equal(first.claimed, true);

  const fresh = await claimSlot(env, "u1", "s", { nowMs: t0 + 5 * 60 * 1000 });
  console.log("بعد ٥ دقايق =", JSON.stringify(fresh));
  assert.equal(fresh.claimed, false);

  const stale = await claimSlot(env, "u1", "s", { nowMs: t0 + LEASE_TTL_MS + 1000 });
  console.log("بعد ٣٠ دقيقة =", JSON.stringify(stale));
  assert.equal(stale.claimed, true);
  assert.notEqual(stale.token, first.token);
});

test("فك القفل بتوكن غلط مايمسحش قفل حد تاني", async () => {
  const env = { DB: new FakeD1() };
  const claim = await claimSlot(env, "u1", "s");
  await releaseSlotClaim(env, "u1", "s", "token-غريب");
  assert.equal(env.DB.claims.size, 1, "قفل صاحبه لسه مكانه");
  await releaseSlotClaim(env, "u1", "s", claim.token);
  assert.equal(env.DB.claims.size, 0);
  assert.equal((await claimSlot(env, "u1", "s")).claimed, true, "بعد الفك بيتحجز تاني");
});

test("من غير D1 مفيش حجز: بنفشل مقفول مش بنرفع مرتين", async () => {
  const out = await claimSlot({}, "u1", "s");
  console.log("no DB →", JSON.stringify(out));
  assert.equal(out.claimed, false);
  assert.equal(out.reason, "no_db");
});

test("الجدول بيتعمل مرة واحدة وبشكل idempotent", async () => {
  const db = new FakeD1();
  await claimSlot({ DB: db }, "u1", "s1");
  await claimSlot({ DB: db }, "u1", "s2");
  const creates = db.calls.filter(c => c.sql.startsWith("CREATE TABLE"));
  console.log("CREATE TABLE calls =", creates.length, "(مرة لكل حجز، وIF NOT EXISTS بتمنع أي أثر)");
  assert.equal(creates.length, 2);
  assert.match(CLAIM_SCHEMA, /PRIMARY KEY \(uid, slot\)/);
});
