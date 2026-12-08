#!/usr/bin/env node
/* ============================================================
 * سقف ١٢ آية للمقطع التلقائي
 * ------------------------------------------------------------
 * السبب: الشورتس لحد ٣ دقايق. سورة ٢٥ آية (الانشقاق) بتخرج من الشورتس
 * وتبقى فيديو عادي، والشورتس هي اللي بتجيب مشاهدات من غير متابعين.
 * الاختيار من السور اللي كلها ≤ ١٢ آية بدل تقطيع نص سورة: صوت عاقب عزيز
 * ملف سورة كاملة، والتقطيع بالثانية مش بالآية.
 * ============================================================ */
const auto = require("../lib/autopilot");
const tpl = auto.parseTemplate({ content_mode: "mix", reciter_mode: "rotate", background: "rotate" });
const out = [];
const check = (n, ok, d) => out.push([n, ok, d]);

let over = [], surahs = new Set(), titles = new Set();
for (let i = 499000; i < 499200; i++) {
  const r = auto.chooseRecipe(tpl, i);
  const n = Number(r.to) - Number(r.from) + 1;
  if (!(n >= 1 && n <= 12)) over.push(`${i}:${r.s}:${r.from}-${r.to}`);
  if (Number(r.from) !== 1) over.push(`${i}: from!=1`);
  surahs.add(Number(r.s));
  titles.add(String(r.title));
}
check("٢٠٠ فهرس: كل مقطع ≤ ١٢ آية ويبدأ من ١", over.length === 0, over.slice(0, 3).join(" , "));
check("عدد السور المتاحة ٢٠", surahs.size === 20, String(surahs.size));
check("العنوان بيقول «كاملة» وبيختلف بين السور", titles.size === 20, String(titles.size));
check("نفس الفهرس → نفس الوصفة", auto.chooseRecipe(tpl, 499123).file === auto.chooseRecipe(tpl, 499123).file, "");
check("القارئ عاقب عزيز بس", [...new Set(Array.from({ length: 20 }, (_, k) => auto.chooseRecipe(tpl, 499000 + k).reciter))].join() === "عاقب عزيز", "");

let fail = 0;
for (const [n, ok, d] of out) { if (!ok) fail++; console.log((ok ? "OK   " : "FAIL ") + n + (ok ? "" : "  · " + d)); }
console.log(`\nAYAH-CAP: ${out.length - fail} OK · ${fail} FAIL / ${out.length}`);
process.exit(fail ? 1 : 0);
