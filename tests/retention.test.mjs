import test from "node:test";
import assert from "node:assert/strict";
import {
  purgeUser, retentionSweep, addToLibrary, markVideoUsed, saveConnection,
  listUsers, listEnabledUsers, saveSettings, putSlot, getLibrary, getSettings,
  getConnection, getNotifications, notify, K, getJson, putJson,
} from "../src/autopilot/store.mjs";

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

function env() { return { KV: new FakeKV(), VIDEOS: new FakeR2() }; }

test("delete-all removes the video objects, the logs and the account data", async () => {
  const e = env();
  const a = await addToLibrary(e.KV, "u1", { blob_key: "u/u1/a.mp4", title: "a" });
  const b = await addToLibrary(e.KV, "u1", { blob_key: "u/u1/b.mp4", title: "b" });
  await e.VIDEOS.put(a.blob_key, new Uint8Array([1]));
  await e.VIDEOS.put(b.blob_key, new Uint8Array([2]));
  await putSlot(e.KV, "u1", "2026-12-07T08", { state: "done" });
  await notify(e.KV, "u1", { kind: "uploaded", text: "ok" });
  await saveConnection(e.KV, "u1", { platform: "youtube", refresh_token: "sealed", status: "connected" });
  await saveSettings(e.KV, "u1", { enabled: true }, null);

  const out = await purgeUser(e, "u1");
  assert.deepEqual(out, { videos: 2, objects: 2, slotDays: 1 });
  assert.deepEqual(e.VIDEOS.deleted.sort(), ["u/u1/a.mp4", "u/u1/b.mp4"]);
  assert.deepEqual(await getLibrary(e.KV, "u1"), []);
  assert.deepEqual(await getNotifications(e.KV, "u1"), []);
  assert.equal(await getConnection(e.KV, "u1"), null);
  assert.equal((await getSettings(e.KV, "u1")).enabled, false);
  assert.deepEqual(await listEnabledUsers(e.KV), []);
  assert.deepEqual(await listUsers(e.KV), []);
  const leftover = [...e.KV.map.keys()].filter(k => k.includes("u1"));
  assert.deepEqual(leftover, []);
});

test("بعد الرفع البلوب بيتمسح مهما كان عمره، والميتاداتا بتفضل", async () => {
  const e = env();
  const old = await addToLibrary(e.KV, "u1", { blob_key: "u/u1/old.mp4", title: "old" });
  const fresh = await addToLibrary(e.KV, "u1", { blob_key: "u/u1/fresh.mp4", title: "fresh" });
  const unused = await addToLibrary(e.KV, "u1", { blob_key: "u/u1/unused.mp4", title: "unused" });
  const now = new Date("2026-12-07T03:05:00Z");
  await markVideoUsed(e.KV, "u1", old.id, new Date(now.getTime() - 31 * 86400000).toISOString(), { yt_id: "yt-old", url: "https://youtu.be/old" });
  await markVideoUsed(e.KV, "u1", fresh.id, new Date(now.getTime() - 2 * 86400000).toISOString(), { yt_id: "yt-fresh", url: "https://youtu.be/fresh" });

  const out = await retentionSweep(e, now);
  console.log("sweep =", JSON.stringify(out), "| deleted =", JSON.stringify(e.VIDEOS.deleted));
  assert.equal(out.objects, 2, "الاتنين اترفعوا، فالاتنين اتمسحوا");
  assert.deepEqual(e.VIDEOS.deleted.sort(), ["u/u1/fresh.mp4", "u/u1/old.mp4"]);
  const kept = (await getLibrary(e.KV, "u1")).map(v => v.id).sort();
  assert.deepEqual(kept, [fresh.id, old.id, unused.id].sort(), "الميتاداتا بتفضل");
  const freshEntry = (await getLibrary(e.KV, "u1")).find(v => v.id === fresh.id);
  assert.equal(freshEntry.yt_id, "yt-fresh");
  assert.equal(freshEntry.url, "https://youtu.be/fresh");
});

test("فيديو لسه ما اترفعش: بيتمسح بعد ٧ أيام، والجديد بيفضل", async () => {
  const e = env();
  const stale = await addToLibrary(e.KV, "u1", { blob_key: "u/u1/stale.mp4", title: "stale" });
  const waiting = await addToLibrary(e.KV, "u1", { blob_key: "u/u1/waiting.mp4", title: "waiting" });
  const now = new Date("2026-12-07T03:05:00Z");
  const lib = await getJson(e.KV, K.library("u1"));
  for (const item of lib) {
    if (item.id === stale.id) item.added_at = new Date(now.getTime() - 8 * 86400000).toISOString();
    if (item.id === waiting.id) item.added_at = new Date(now.getTime() - 6 * 86400000).toISOString();
  }
  await putJson(e.KV, K.library("u1"), lib);

  const out = await retentionSweep(e, now);
  console.log("sweep =", JSON.stringify(out), "| deleted =", JSON.stringify(e.VIDEOS.deleted));
  assert.equal(out.dropped, 1);
  assert.deepEqual(e.VIDEOS.deleted, ["u/u1/stale.mp4"]);
  assert.deepEqual((await getLibrary(e.KV, "u1")).map(v => v.id), [waiting.id]);
});

test("retention prunes slot logs older than a year and keeps recent ones", async () => {
  const e = env();
  await putSlot(e.KV, "u1", "2025-01-05T08", { state: "done" });
  await putSlot(e.KV, "u1", "2026-12-01T08", { state: "done" });
  const out = await retentionSweep(e, new Date("2026-12-07T03:05:00Z"));
  assert.equal(out.slotDays, 1);
  const days = [...e.KV.map.keys()].filter(k => k.startsWith("ap:slots:u1:"));
  assert.deepEqual(days, ["ap:slots:u1:2026-12-01"]);
});

test("a user who only added a video is still reachable by the retention sweep", async () => {
  const e = env();
  await addToLibrary(e.KV, "u2", { blob_key: "u/u2/a.mp4", title: "a" });
  assert.deepEqual(await listUsers(e.KV), ["u2"]);
  assert.deepEqual(await listEnabledUsers(e.KV), []);
  const out = await retentionSweep(e, new Date("2026-12-07T03:05:00Z"));
  assert.equal(out.users, 1);
});
