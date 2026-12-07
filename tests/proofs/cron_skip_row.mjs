/* إثبات حي: تشغيل الكرون على KV وهمي وطبع صفوف التخطي كاملة. */
import { runAutopilot } from "/tmp/qr/src/autopilot/routes.mjs";
import { seal, randomKeyB64url } from "/tmp/qr/src/autopilot/tokens.mjs";
import * as S from "/tmp/qr/src/autopilot/store.mjs";
import * as C from "/tmp/qr/src/autopilot/consent.mjs";
import { FakeD1 } from "/tmp/qr/tests/helpers/fake-d1.mjs";

const NOW = new Date("2026-12-07T06:05:00.000Z");

class FakeKV {
  constructor() { this.map = new Map(); }
  async get(k) { return this.map.has(k) ? this.map.get(k) : null; }
  async put(k, v) { this.map.set(String(k), String(v)); }
  async delete(k) { this.map.delete(k); }
  async list({ prefix = "" } = {}) {
    return { keys: [...this.map.keys()].filter((k) => k.startsWith(prefix)).sort().map((name) => ({ name })), list_complete: true };
  }
}
const VIDEOS = {
  store: new Map(),
  async get() { return { arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer }; },
  async put(k, v) { this.store.set(k, v); return { key: k }; },
  async delete(k) { this.store.delete(k); },
  async list({ prefix = "" } = {}) { return { objects: [...this.store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
};
const noFetch = async (url, opts = {}) => {
  throw new Error("SHOULD NOT CALL NETWORK: " + opts.method + " " + url);
};

async function setup({ autopilot, consent, killSwitch }) {
  const kv = new FakeKV();
  const tokenKey = randomKeyB64url();
  await S.saveSettings(kv, "u1", { enabled: true, per_day: 3, start_hour: 8, tz: "Africa/Cairo" }, null);
  await S.saveConnection(kv, "u1", { platform: "youtube", channel_id: "c1", channel_title: "قناة تجريبية", refresh_token: await seal(tokenKey, "refresh-token"), status: "connected" });
  await S.addToLibrary(kv, "u1", { blob_key: "u/u1/a.mp4", title: "فيديو تجريبي", caption: "وصف", hashtags: "#quran" });
  if (consent) await C.setPublishConsent(kv, "u1", { channel_title: "قناة تجريبية", per_day: 3, visibility: "private", now: NOW });
  if (autopilot) await kv.put(C.C.autopilot("u1"), "1");
  if (killSwitch) await C.setKillSwitch(kv, true, { by: "proof" });
  return { kv, env: { KV: kv, VIDEOS, DB: new FakeD1(), GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "sec", TOKEN_KEY: tokenKey, UPLOAD_PROJECT_ID: "p" } };
}

for (const [label, cfg] of [["autopilot off", { autopilot: false, consent: true }], ["no consent", { autopilot: true, consent: false }], ["kill switch", { autopilot: true, consent: true, killSwitch: true }]]) {
  const { kv, env } = await setup(cfg);
  const run = await runAutopilot(env, NOW, { fetchImpl: noFetch });
  const log = await C.readUploadLog(kv, "u1");
  console.log("=== " + label + " ===");
  console.log("run:", JSON.stringify(run));
  console.log("skip row:", JSON.stringify(log[0], null, 0));
  const notifs = await S.getNotifications(kv, "u1");
  console.log("notification:", JSON.stringify(notifs.map((n) => ({ kind: n.kind, needs: n.needs }))));
  console.log("");
}
