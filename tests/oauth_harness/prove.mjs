/* إثبات محلي: node tests/oauth_harness/prove.mjs  (لازم wrangler dev شغال على BASE) */
const BASE = process.env.BASE || "http://127.0.0.1:8801";
const out = [];
const j = (o) => JSON.stringify(o);

let r = await fetch(BASE + "/api/oauth/start", { redirect: "manual" });
const loc = r.headers.get("location") || "";
out.push(["a) start → 302 لـ accounts.google.com مع state موقّع",
  r.status === 302 && /^https:\/\/accounts\.google\.com\//.test(loc) && /[?&]state=/.test(loc),
  `status=${r.status} loc=${loc.slice(0, 80)}`]);
const state = decodeURIComponent((loc.match(/[?&]state=([^&]+)/) || [])[1] || "");

const bad = state.slice(0, -2) + (state.slice(-2) === "AA" ? "BB" : "AA");
r = await fetch(BASE + "/api/oauth/callback?state=" + encodeURIComponent(bad) + "&code=x", { redirect: "manual" });
out.push(["b) state متلاعب فيه → مرفوض", r.status === 400, `status=${r.status}`]);

const exp = await (await fetch(BASE + "/__sign_expired")).json();
r = await fetch(BASE + "/api/oauth/callback?state=" + encodeURIComponent(exp.state) + "&code=x", { redirect: "manual" });
out.push(["b2) state منتهي → مرفوض", r.status === 400, `status=${r.status}`]);

r = await fetch(BASE + "/api/oauth/callback?state=" + encodeURIComponent(state) + "&code=dummy", { redirect: "manual" });
const loc2 = r.headers.get("location") || "";
out.push(["c) state صحيح → بيتجاوز فحص الحالة ويحاول تبادل التوكن",
  r.status === 302 && /youtube=/.test(loc2), `status=${r.status} loc=${loc2.slice(0, 80)}`]);

let fail = 0;
for (const [n, ok, d] of out) { if (!ok) fail++; console.log((ok ? "OK   " : "FAIL ") + n + "  · " + d); }
console.log(`\nOAUTH HARNESS: ${out.length - fail} OK · ${fail} FAIL / ${out.length}`);
process.exit(fail ? 1 : 0);
