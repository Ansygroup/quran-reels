/* Autopilot on with no YouTube channel must not keep failing the runner: it is switched off and reported. */
import { handleYt } from "../src/yt.js";
const bad = []; const ok = (c, m) => { if (!c) bad.push(m); };
const store = new Map();
const env = { KV: { get: async (k) => store.has(k) ? JSON.parse(store.get(k)) : null, put: async (k, v) => { store.set(k, v); }, list: async () => ({ keys: [] }) }, CRON_SECRET: "s".repeat(40) };
store.set("ap:uidA", JSON.stringify({ enabled: true, template: {}, settings_revision: "r1" }));
const call = async (path, method, body) => { const u = new URL("https://quranreels.chatora.us.ci" + path); const rq = new Request(u, { method, body: body ? JSON.stringify(body) : undefined, headers: { authorization: "Bearer " + "s".repeat(40) } }); return handleYt(rq, env, u, u.pathname); };
const r = await call("/api/cron/token", "POST", { uid: "uidA" });
ok(r.status === 404, "no channel is 404, got " + r.status);
const rec = JSON.parse(store.get("ap:uidA"));
ok(rec.enabled === false && rec.last_status === "no_channel", "autopilot switched off: " + JSON.stringify(rec));
const r2 = await call("/api/cron/token", "POST", { uid: "uidA" });
ok(r2.status === 409, "disabled user is refused (not a 404 failure), got " + r2.status);
if (bad.length) { console.error("FAIL", bad); process.exit(1); }
console.log("no-channel PASS");
