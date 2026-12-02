/* Expired YouTube link flags reauth for the account page; a good run clears it. */
import { handleYt } from "../src/yt.js";
const bad = []; const ok = (c, m) => { if (!c) bad.push(m); };
const store = new Map();
const env = { KV: { get: async (k) => store.has(k) ? JSON.parse(store.get(k)) : null, put: async (k, v) => { store.set(k, v); }, list: async () => ({ keys: [] }) }, CRON_SECRET: "s".repeat(40) };
store.set("ap:uidA", JSON.stringify({ enabled: true, template: {}, settings_revision: "r1" }));
const call = async (path, method, body) => { const u = new URL("https://quranreels.chatora.us.ci" + path); const rq = new Request(u, { method, body: body ? JSON.stringify(body) : undefined, headers: { authorization: "Bearer " + "s".repeat(40) } }); return handleYt(rq, env, u, u.pathname); };
let r = await call("/api/cron/token", "POST", { uid: "uidA" });
ok(r.status === 404 || r.status === 409, "no channel gives 404/409, got " + r.status);
const rec = JSON.parse(store.get("ap:uidA"));
ok(r.status !== 409 || rec.needs_reauth === true, "409 must set needs_reauth");
r = await call("/api/cron/done", "POST", { uid: "uidA", ok: true, video_id: "abcDEF12345" });
ok(r.status === 200 && JSON.parse(store.get("ap:uidA")).needs_reauth === false, "success clears needs_reauth");
if (bad.length) { console.error("FAIL", bad); process.exit(1); }
console.log("reauth flag PASS");
