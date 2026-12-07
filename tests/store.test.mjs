import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../src/autopilot/store.mjs";

class FakeKV {
  constructor() { this.map = new Map(); }
  #key(k) { if (typeof k !== "string") throw new Error(`KV key must be a string, got ${typeof k}`); return k; }
  async get(k) { k = this.#key(k); return this.map.has(k) ? this.map.get(k) : null; }
  async put(k, v) { this.map.set(this.#key(k), String(v)); }
  async delete(k) { this.map.delete(this.#key(k)); }
}

test("the library drains oldest first and never repeats a used video", async () => {
  const kv = new FakeKV();
  const a = await S.addToLibrary(kv, "u1", { blob_key: "k/a.mp4", title: "a" });
  const b = await S.addToLibrary(kv, "u1", { blob_key: "k/b.mp4", title: "b" });
  const list = await S.getLibrary(kv, "u1");
  assert.equal(S.pickNextVideo(list).id, a.id);
  await S.markVideoUsed(kv, "u1", a.id);
  const after = await S.getLibrary(kv, "u1");
  assert.equal(S.pickNextVideo(after).id, b.id);
  await S.markVideoUsed(kv, "u1", b.id);
  assert.equal(S.pickNextVideo(await S.getLibrary(kv, "u1")), null);
});

test("the library is capped and rejects an entry without a storage key", async () => {
  const kv = new FakeKV();
  for (let i = 0; i < S.MAX_LIBRARY + 5; i++) {
    await S.addToLibrary(kv, "u1", { blob_key: `k/${i}.mp4`, title: `v${i}` });
  }
  assert.equal((await S.getLibrary(kv, "u1")).length, S.MAX_LIBRARY);
  await assert.rejects(() => S.addToLibrary(kv, "u1", { title: "no key" }));
});

test("a stale revision cannot overwrite newer settings", async () => {
  const kv = new FakeKV();
  const first = await S.saveSettings(kv, "u1", { per_day: 2, start_hour: 8, tz: "Africa/Cairo" }, null);
  assert.equal(first.ok, true);
  const conflict = await S.saveSettings(kv, "u1", { per_day: 3 }, "stale-revision");
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflict, true);
  const good = await S.saveSettings(kv, "u1", { per_day: 3 }, first.settings.revision);
  assert.equal(good.ok, true);
  assert.equal(good.settings.per_day, 3);
});

test("enabling and disabling keeps the cron index in step", async () => {
  const kv = new FakeKV();
  const on = await S.saveSettings(kv, "u1", { enabled: true }, null);
  assert.deepEqual(await S.listEnabledUsers(kv), ["u1"]);
  await S.saveSettings(kv, "u1", { enabled: false }, on.settings.revision);
  assert.deepEqual(await S.listEnabledUsers(kv), []);
});

test("a server-initiated disable does not need a revision", async () => {
  const kv = new FakeKV();
  await S.saveSettings(kv, "u1", { enabled: true }, null);
  const off = await S.forceSettings(kv, "u1", { enabled: false });
  assert.equal(off.enabled, false);
  assert.deepEqual(await S.listEnabledUsers(kv), []);
});

test("slot records are grouped per local day", async () => {
  const kv = new FakeKV();
  await S.putSlot(kv, "u1", "2026-12-07T08", { state: "done", yt_id: "v1" });
  await S.putSlot(kv, "u1", "2026-12-07T16", { state: "retry", next_attempt_at: "2026-12-07T13:00:00Z" });
  const day = await S.getDaySlots(kv, "u1", "2026-12-07");
  assert.deepEqual(Object.keys(day).sort(), ["08", "16"]);
  assert.equal((await S.getSlot(kv, "u1", "2026-12-07T08")).state, "done");
});

test("notifications stay bounded and newest first", async () => {
  const kv = new FakeKV();
  for (let i = 0; i < S.MAX_NOTIFICATIONS + 5; i++) await S.notify(kv, "u1", { kind: "t", text: `n${i}` });
  const list = await S.getNotifications(kv, "u1");
  assert.equal(list.length, S.MAX_NOTIFICATIONS);
  assert.equal(list[0].text, `n${S.MAX_NOTIFICATIONS + 4}`);
});
