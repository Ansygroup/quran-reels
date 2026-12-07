/*
 * اختبار تزامن: كورتين بيشتغلوا في نفس اللحظة.
 * الحجز على السلوت بيتم بـR2 conditional put (If-None-Match: *)، وCloudflare
 * بتضمن إن الكتابات الشرطية على نفس المفتاح بتتنفّذ بالتسلسل وإن واحد بس بينجح:
 * https://developers.cloudflare.com/r2/reference/consistency/
 */
import test from "node:test";
import assert from "node:assert/strict";
import { runAutopilot } from "../src/autopilot/routes.mjs";
import { seal, randomKeyB64url } from "../src/autopilot/tokens.mjs";
import * as S from "../src/autopilot/store.mjs";
import { setPublishConsent } from "../src/autopilot/consent.mjs";
import { FakeD1 } from "./helpers/fake-d1.mjs";

class SlowKV {
  constructor() { this.map = new Map(); }
  #key(k) { if (typeof k !== "string") throw new Error(`KV key must be a string, got ${typeof k}`); return k; }
  async get(k) { await new Promise(r => setTimeout(r, 2)); k = this.#key(k); return this.map.has(k) ? this.map.get(k) : null; }
  async put(k, v) { await new Promise(r => setTimeout(r, 1)); this.map.set(this.#key(k), String(v)); }
  async delete(k) { this.map.delete(this.#key(k)); }
  async list({ prefix = "" } = {}) {
    const names = [...this.map.keys()].filter(k => k.startsWith(prefix)).sort();
    return { keys: names.map(name => ({ name })), list_complete: true };
  }
}

class ConditionalR2 {
  constructor() { this.store = new Map(); this.puts = []; }
  /* The check and the write happen in one synchronous block, which is atomic in JS
   * and mirrors R2's documented serialization of conditional writes. */
  async put(k, v, opts = {}) {
    if (opts.onlyIf && opts.onlyIf.etagDoesNotMatch === "*" && this.store.has(k)) return null;
    this.store.set(k, v);
    this.puts.push(k);
    return { key: k };
  }
  async get(k) { return this.store.has(k) ? { arrayBuffer: async () => this.store.get(k) } : null; }
  async delete(k) { this.store.delete(k); }
  async list({ prefix = "" } = {}) {
    return { objects: [...this.store.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) };
  }
}

async function makeEnv() {
  const kv = new SlowKV();
  const r2 = new ConditionalR2();
  const tokenKey = randomKeyB64url();
  await S.saveSettings(kv, "u1", { enabled: true, per_day: 3, start_hour: 8, tz: "Africa/Cairo" }, null);
  await S.saveConnection(kv, "u1", {
    platform: "youtube", channel_id: "c1", channel_title: "قناة", status: "connected",
    refresh_token: await seal(tokenKey, "refresh"),
  });
  await setPublishConsent(kv, "u1", { channel_title: "قناة تجريبية", per_day: 3, visibility: "private" });
  await kv.put(`ap:autopilot:${"u1"}`, "1");
  await S.addToLibrary(kv, "u1", { blob_key: "u/u1/a.mp4", title: "أ" });
  await S.addToLibrary(kv, "u1", { blob_key: "u/u1/b.mp4", title: "ب" });
  r2.store.set("u/u1/a.mp4", new Uint8Array([1, 2, 3, 4]).buffer);
  r2.store.set("u/u1/b.mp4", new Uint8Array([5, 6, 7, 8]).buffer);
  const db = new FakeD1();
  return { kv, r2, db, env: { KV: kv, VIDEOS: r2, DB: db, GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "sec", TOKEN_KEY: tokenKey } };
}

function googleFetch({ initStatus = 200 } = {}) {
  const calls = { init: 0, put: 0 };
  const impl = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }), { status: 200 });
    }
    if (u.includes("/upload/youtube/v3/videos") && opts.method === "POST") {
      calls.init++;
      if (initStatus !== 200) return new Response('{"error":{"errors":[{"reason":"backendError"}]}}', { status: initStatus });
      return new Response("", { status: 200, headers: { location: "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=x" } });
    }
    if (opts.method === "PUT") {
      calls.put++;
      return new Response(JSON.stringify({ id: `vid-${calls.put}`, status: { uploadStatus: "uploaded" } }), { status: 200 });
    }
    throw new Error(`unexpected ${u}`);
  };
  return { impl, calls };
}

const NOW = new Date("2026-12-07T06:05:00.000Z"); // 08:05 Cairo

test("كورتين في نفس اللحظة: رفعة واحدة بالظبط", async () => {
  const { kv, r2, db, env } = await makeEnv();
  const g = googleFetch();
  const [a, b] = await Promise.all([
    runAutopilot(env, NOW, { fetchImpl: g.impl }),
    runAutopilot(env, NOW, { fetchImpl: g.impl }),
  ]);
  console.log("run A =", JSON.stringify(a));
  console.log("run B =", JSON.stringify(b));
  console.log("upload init calls =", g.calls.init, "| put calls =", g.calls.put);
  console.log("D1 claims =", JSON.stringify([...db.claims.values()]));

  assert.equal(a.uploaded + b.uploaded, 1, "بالظبط رفعة واحدة");
  assert.equal(g.calls.init, 1, "نداء بدء رفع واحد بس");
  assert.ok(a.skipped + b.skipped >= 1, "الكورن التاني شاف السلوت محجوز وخرج");
  assert.equal((await S.getLibrary(env.KV, "u1")).filter(v => v.used_at).length, 1);
  const locks = [...db.claims.values()].filter(c => c.uid === "u1");
  assert.equal(locks.length, 1, "صف حجز واحد بس اتحجز للسلوت");
});

test("لو الرفع فشل قبل ما يبدأ، الحجز بيتفكّ والمحاولة اللي بعدها بترفع", async () => {
  const { kv, r2, db, env } = await makeEnv();
  const first = googleFetch({ initStatus: 503 });
  const run1 = await runAutopilot(env, NOW, { fetchImpl: first.impl });
  console.log("run 1 (init 503) =", JSON.stringify(run1));
  console.log("claims after failure =", JSON.stringify([...db.claims.values()]));
  const slot = await S.getSlot(env.KV, "u1", "2026-12-07T08");
  console.log("slot after failure =", JSON.stringify(slot));
  assert.equal(run1.uploaded, 0);
  assert.equal(slot.state, "retry");
  assert.deepEqual([...db.claims.values()], []);

  const second = googleFetch();
  const run2 = await runAutopilot(env, new Date(NOW.getTime() + 90_000), { fetchImpl: second.impl });
  console.log("run 2 (after backoff) =", JSON.stringify(run2));
  assert.equal(run2.uploaded, 1);
  assert.equal((await S.getSlot(env.KV, "u1", "2026-12-07T08")).state, "done");
});
