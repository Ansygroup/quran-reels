/* Autopilot errors name the failing stage; expired YouTube token is flagged for reconnect. */
const assert = require("node:assert/strict");
const g = require("../scripts/gha_autopilot");
const auto = require("../lib/autopilot");
const base = { auto, render: async () => ({ buffer: Buffer.alloc(10), mime: "video/webm" }), call: async () => ({ access_token: "T" }), upload: async () => "abcdefghijk" };
(async () => {
  await assert.rejects(g.processOne({ uid: "u1", template: {} }, "2026-12-02", { ...base, render: async () => { throw new Error("chrome crashed"); } }), e => e.stage === "render" && /^\[render\] chrome/.test(e.message) && !e.reconnect);
  await assert.rejects(g.processOne({ uid: "u1", template: {} }, "2026-12-02", { ...base, call: async () => { throw new Error("/api/cron/token 401 invalid_grant"); } }), e => e.stage === "token" && e.reconnect === true);
  await assert.rejects(g.processOne({ uid: "u1", template: {} }, "2026-12-02", { ...base, upload: async () => { throw new Error("youtube init 403 quotaExceeded"); } }), e => e.stage === "upload" && !e.reconnect);
  assert.equal(await g.processOne({ uid: "u1", template: {} }, "2026-12-02", base), "abcdefghijk");
  console.log("ALL OK: stage-tagged autopilot errors");
})().catch(e => { console.error(e); process.exitCode = 1; });
