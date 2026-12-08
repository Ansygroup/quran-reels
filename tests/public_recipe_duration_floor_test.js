#!/usr/bin/env node
/* ============================================================
 * أرضية المدة: مفيش مقطع أقل من ١٥ ثانية
 * ------------------------------------------------------------
 * السور القصيرة (الكوثر ٣ آيات، الإخلاص ٤) ممكن تطلع مقاطع ضعيفة في الشورتس.
 * الأرقام في content/reciter-durations.json مقيسة بـ ffprobe على ملف الصوت
 * الحقيقي، مش مقدّرة من عدد الآيات. التيست بيفشل لو دخلت سورة في الحصر من
 * غير قياس، أو لو أي مقطع طلع تحت ١٥ ثانية أو فوق ٣ دقايق.
 * ============================================================ */
const auto = require("../lib/autopilot");
const durations = require("../content/reciter-durations.json");
const MIN = 15, MAX = 180;
const out = [];
const check = (n, ok, d) => out.push([n, ok, d]);

const tpl = auto.parseTemplate({ content_mode: "mix", reciter_mode: "rotate", background: "rotate" });
const pool = new Set();
for (let i = 499000; i < 499200; i++) pool.add(Number(auto.chooseRecipe(tpl, i).s));

const missing = [...pool].filter((s) => !durations[String(s)]);
check("كل سورة في الحصر لها مدة مقيسة", missing.length === 0, missing.join(","));

const short = [], long = [], rows = [];
for (const s of pool) {
  const d = durations[String(s)];
  if (!(d >= MIN)) short.push(s + "=" + d + "s");
  if (d > MAX) long.push(s + "=" + d + "s");
  rows.push(d);
}
check("مفيش مقطع أقل من " + MIN + " ثانية", short.length === 0, short.join(" , "));
check("مفيش مقطع أطول من " + MAX + " ثانية", long.length === 0, long.join(" , "));
rows.sort((a, b) => a - b);
check("الحصر ٢٠ سورة", pool.size === 20, String(pool.size));
check("أقصر وأطول مقطع مقيسين", rows.length === pool.size, "أقصر " + rows[0] + "s · أطول " + rows[rows.length - 1] + "s");

let fail = 0;
for (const [n, ok, d] of out) { if (!ok) fail++; console.log((ok ? "OK   " : "FAIL ") + n + (d ? "  · " + d : "")); }
console.log("\nDURATION-FLOOR: " + (out.length - fail) + " OK · " + fail + " FAIL / " + out.length);
process.exit(fail ? 1 : 0);
