import test from "node:test";
import assert from "node:assert/strict";
import { reserveUpload, releaseUpload, readUsage, quotaDayKey, DAILY_UPLOAD_CAP, SAFETY_MARGIN } from "../src/autopilot/quota.mjs";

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
  const kv = new FakeKV();
  const now = new Date("2026-12-07T12:00:00Z");
  const ceiling = DAILY_UPLOAD_CAP - SAFETY_MARGIN;
  await kv.put(`ap:quota:${quotaDayKey(now)}`, String(ceiling - 1));
  const last = await reserveUpload(kv, now);
  assert.equal(last.ok, true);
  assert.equal(last.used, ceiling);
  const blocked = await reserveUpload(kv, now);
  assert.equal(blocked.ok, false);
  assert.equal(await readUsage(kv, now), ceiling);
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
