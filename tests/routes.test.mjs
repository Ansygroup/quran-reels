import test from "node:test";
import assert from "node:assert/strict";
import { runAutopilot } from "../src/autopilot/routes.mjs";
import { seal, randomKeyB64url } from "../src/autopilot/tokens.mjs";
import * as S from "../src/autopilot/store.mjs";
import { setPublishConsent } from "../src/autopilot/consent.mjs";
import { quotaDayKey } from "../src/autopilot/quota.mjs";
import { FakeD1 } from "./helpers/fake-d1.mjs";

class FakeKV {
  constructor() { this.map = new Map(); }
  #key(k) { if (typeof k !== "string") throw new Error(`KV key must be a string, got ${typeof k}`); return k; }
  async get(k) { k = this.#key(k); return this.map.has(k) ? this.map.get(k) : null; }
  async put(k, v) { this.map.set(this.#key(k), String(v)); }
  async delete(k) { this.map.delete(this.#key(k)); }
}

const VIDEOS = {
  store: new Map(),
  deleted: [],
  async get() { return { arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer }; },
  async put(k, v, opts = {}) {
    if (opts.onlyIf && opts.onlyIf.etagDoesNotMatch === "*" && VIDEOS.store.has(k)) return null;
    VIDEOS.store.set(k, v);
    return { key: k };
  },
  async delete(k) { VIDEOS.deleted.push(k); VIDEOS.store.delete(k); },
  async list({ prefix = "" } = {}) {
    return { objects: [...VIDEOS.store.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) };
  },
};

function googleFetch({ tokenStatus = 200, putThrows = false } = {}) {
  const calls = [];
  const impl = async (url, opts = {}) => {
    calls.push({ url: String(url), method: opts.method });
    if (String(url).includes("oauth2.googleapis.com/token")) {
      return tokenStatus === 200
        ? new Response(JSON.stringify({ access_token: "at-123", expires_in: 3600 }), { status: 200 })
        : new Response(JSON.stringify({ error: "invalid_grant" }), { status: tokenStatus });
    }
    if (String(url).includes("/upload/youtube/v3/videos") && opts.method === "POST") {
      return new Response("", {
        status: 200,
        headers: { location: "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=abc" },
      });
    }
    if (opts.method === "PUT") {
      if (putThrows) throw new Error("socket hang up");
      return new Response(JSON.stringify({ id: "vid-1", status: { uploadStatus: "uploaded", privacyStatus: "private" } }), { status: 200 });
    }
    throw new Error(`unexpected call ${opts.method} ${url}`);
  };
  return { impl, calls };
}

async function setup({ enabled = true, perDay = 3, startHour = 8, quota } = {}) {
  VIDEOS.store.clear(); // بلوبات الاختبار
  VIDEOS.deleted.length = 0;
  const kv = new FakeKV();
  const tokenKey = randomKeyB64url();
  await S.saveSettings(kv, "u1", { enabled, per_day: perDay, start_hour: startHour, tz: "Africa/Cairo" }, null);
  await S.saveConnection(kv, "u1", {
    platform: "youtube", channel_id: "c1", channel_title: "قناة تجريبية",
    refresh_token: await seal(tokenKey, "refresh-token"), status: "connected",
  });
  await setPublishConsent(kv, "u1", { channel_title: "قناة تجريبية", per_day: 3, visibility: "private" });
  await kv.put(`ap:autopilot:${"u1"}`, "1");
  await S.addToLibrary(kv, "u1", { blob_key: "u/u1/a.mp4", title: "فيديو ١", caption: "وصف", hashtags: "#quran" });
  VIDEOS.store.set("u/u1/a.mp4", new Uint8Array([1, 2, 3, 4]).buffer);
  if (quota !== undefined) await kv.put(`ap:quota:unset:${quotaDayKey(SLOT_NOW)}`, String(quota));
  return { kv, env: { KV: kv, VIDEOS, DB: new FakeD1(), GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "sec", TOKEN_KEY: tokenKey, FIREBASE_PROJECT_ID: "p" } };
}

const SLOT_NOW = new Date("2026-12-07T06:05:00.000Z"); // 08:05 Cairo

test("one due slot uploads exactly one library video and schedules it", async () => {
  const { kv, env } = await setup();
  const g = googleFetch();
  const summary = await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  assert.equal(summary.uploaded, 1);
  assert.equal(summary.quota_used, 1);

  const slot = await S.getSlot(kv, "u1", "2026-12-07T08");
  assert.equal(slot.state, "done");
  assert.equal(slot.yt_id, "vid-1");
  assert.equal(slot.publish_at, "2026-12-07T06:00:00.000Z"); // 08:00 Cairo

  const library = await S.getLibrary(kv, "u1");
  assert.ok(library[0].used_at);
  assert.equal((await S.getNotifications(kv, "u1"))[0].kind, "uploaded");

  // البلوب بيتمسح فورًا بعد الرفع، والميتاداتا بس هي اللي بتفضل
  console.log("blob deleted =", JSON.stringify(VIDEOS.deleted), "| yt_id =", library[0].yt_id, "| url =", library[0].url);
  assert.ok(VIDEOS.deleted.includes("u/u1/a.mp4"), "البلوب اتمسح بعد الرفع");
  assert.equal(VIDEOS.store.has("u/u1/a.mp4"), false);
  assert.equal(library[0].yt_id, "vid-1");
  assert.ok(String(library[0].url || "").includes("vid-1"));
});

test("the same slot is never uploaded twice", async () => {
  const { env } = await setup();
  const g = googleFetch();
  await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  const before = g.calls.length;
  const second = await runAutopilot(env, new Date(SLOT_NOW.getTime() + 15 * 60 * 1000), { fetchImpl: g.impl });
  assert.equal(second.uploaded, 0);
  assert.equal(g.calls.length, before);
});

test("an exhausted daily quota defers instead of uploading", async () => {
  const { env } = await setup({ quota: 96 });
  const g = googleFetch();
  const summary = await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  assert.equal(summary.uploaded, 0);
  assert.equal(summary.deferred, 1);
  assert.equal(g.calls.length, 0);
});

test("a dead refresh token disables the user and asks for a reconnect", async () => {
  const { kv, env } = await setup();
  const g = googleFetch({ tokenStatus: 400 });
  const summary = await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  assert.equal(summary.uploaded, 0);
  const conn = await S.getConnection(kv, "u1");
  assert.equal(conn.status, "needs_reconnect");
  const settings = await S.getSettings(kv, "u1");
  assert.equal(settings.enabled, false);
  assert.equal(await kv.get(`ap:quota:unset:${quotaDayKey(SLOT_NOW)}`), "0"); // reservation released
  assert.equal((await S.getNotifications(kv, "u1"))[0].kind, "needs_reconnect");
});

test("an interrupted upload is marked ambiguous and never retried automatically", async () => {
  const { kv, env } = await setup();
  const g = googleFetch({ putThrows: true });
  await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  const slot = await S.getSlot(kv, "u1", "2026-12-07T08");
  assert.equal(slot.state, "unknown");

  const before = g.calls.length;
  const second = await runAutopilot(env, new Date(SLOT_NOW.getTime() + 10 * 60 * 1000), { fetchImpl: g.impl });
  assert.equal(second.uploaded, 0);
  assert.equal(g.calls.length, before);
});

test("an empty library uploads nothing and says so", async () => {
  const { kv, env } = await setup();
  await S.markVideoUsed(kv, "u1", (await S.getLibrary(kv, "u1"))[0].id);
  const g = googleFetch();
  const summary = await runAutopilot(env, SLOT_NOW, { fetchImpl: g.impl });
  assert.equal(summary.uploaded, 0);
  assert.equal(g.calls.length, 0);
  assert.equal((await S.getNotifications(kv, "u1"))[0].kind, "empty_library");
});
