#!/usr/bin/env node
/* ============================================================
 * أول ربط بيفعّل الأتمتة · إعادة الربط مبتفعّلش حاجة
 * ------------------------------------------------------------
 * الحالة اللي اتصلحت بالغلط (٨ ديسمبر): الـcallback كان بيفعّل الأتمتة على
 * أي ربط، فإعادة الربط أو تجديد التوكن كانت بتشغّل النشر عند واحد كان
 * واقفه بقصد. القاعدة دلوقتي: أول ربط بس، واللي وقف يفضل واقف.
 * ============================================================ */
(async () => {
  const { autoEnableOnLink, markLinked } = await import("../src/autopilot/firstlink.mjs");
  const fakeKv = () => { const m = new Map(); return { get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, _m: m }; };
  const out = [];
  const check = (name, ok, detail) => out.push([name, ok, detail]);

  let kv = fakeKv();
  let v = await autoEnableOnLink({ kv, uid: "u1", enabledUsers: [], cap: 3 });
  check("أول ربط → يفعّل", v.enable === true && v.reason === "first", JSON.stringify(v));

  await markLinked({ kv, uid: "u1", now: new Date("2026-12-08T09:00:00Z") });
  check("العلامة اتكتبت", (await kv.get("ap:ever:u1")) === "2026-12-08T09:00:00.000Z", await kv.get("ap:ever:u1"));

  v = await autoEnableOnLink({ kv, uid: "u1", enabledUsers: [], cap: 3 });
  check("وقّف ثم أعد الربط → يفضل واقف", v.enable === false && v.reason === "relinked", JSON.stringify(v));

  v = await autoEnableOnLink({ kv, uid: "u1", enabledUsers: ["u1"], cap: 3 });
  check("كان شغال وأعاد الربط → منلمسش حالته", v.enable === false && v.reason === "relinked", JSON.stringify(v));

  kv = fakeKv();
  v = await autoEnableOnLink({ kv, uid: "u2", enabledUsers: ["a", "b", "c"], cap: 3 });
  check("أول ربط والمشروع واصل السقف → منفعّلش", v.enable === false && v.reason === "cap", JSON.stringify(v));
  check("السقف مش بيكتب العلامة", (await kv.get("ap:ever:u2")) === null, String(await kv.get("ap:ever:u2")));
  v = await autoEnableOnLink({ kv, uid: "u2", enabledUsers: ["a", "b"], cap: 3 });
  check("بعد ما المساحة اتحرّرت → يفعّل", v.enable === true && v.reason === "first", JSON.stringify(v));

  v = await autoEnableOnLink({ kv: fakeKv(), uid: "", enabledUsers: [], cap: 3 });
  check("من غير uid → مفيش تفعيل", v.enable === false && v.reason === "no_uid", JSON.stringify(v));

  let fail = 0;
  for (const [n, ok, d] of out) { if (!ok) fail++; console.log((ok ? "OK   " : "FAIL ") + n + (ok ? "" : "  · " + d)); }
  console.log(`\nFIRST-LINK: ${out.length - fail} OK · ${fail} FAIL / ${out.length}`);
  process.exit(fail ? 1 : 0);
})();
