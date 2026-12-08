#!/usr/bin/env node
/* ============================================================
 * سلوتات اليوم الواحد لازم تطلع فيديوهات مختلفة
 * ------------------------------------------------------------
 * العطل: المولّد كان بيحسب فهرس الوصفة من اليوم بس (dayIndex)، فالتلات
 * سلوتات بتوع نفس اليوم كانوا بياخدوا نفس السورة ونفس الآيات — تلات
 * نسخ متطابقة تتنشر في يوم واحد. الفهرس بقى يوم×٢٤ + الساعة.
 * ============================================================ */
const auto = require("../lib/autopilot");
const { slotIndex } = require("../scripts/gha_autopilot.js");

const tpl = auto.parseTemplate({ content_mode: "mix", reciter_mode: "rotate", background: "rotate" });
const recipeFor = (slot, day) => auto.chooseRecipe(tpl, slotIndex({ slot }, day)).file;
const out = [];
const check = (n, ok, d) => out.push([n, ok, d]);

const day = "2026-12-08";
const a = recipeFor(day + "T08", day);
const b = recipeFor(day + "T16", day);
const c = recipeFor(day + "T00", day);
check("تلات سلوتات في نفس اليوم → تلات وصفات مختلفة", new Set([a, b, c]).size === 3, [a, b, c].join(" | "));
check("نفس السلوت مرتين → نفس الوصفة", recipeFor(day + "T16", day) === b, b);
check("نفس الساعة في يوم تاني → وصفة مختلفة", recipeFor("2026-12-09T16", "2026-12-09") !== b, recipeFor("2026-12-09T16", "2026-12-09"));
check("فهرس السلوت = يوم×٣ + موقع السلوت في اليوم", slotIndex({ slot: day + "T16" }, day) === slotIndex({ slot: day + "T08" }, day) + 1 && slotIndex({ slot: day + "T00" }, day) === slotIndex({ slot: day + "T08" }, day) - 1, String(slotIndex({ slot: day + "T16" }, day)));
check("سلوت مش مكتوب صح → مفيش انفجار", Number.isFinite(slotIndex({}, day)), String(slotIndex({}, day)));

let fail = 0;
for (const [n, ok, d] of out) { if (!ok) fail++; console.log((ok ? "OK   " : "FAIL ") + n + (ok ? "" : "  · " + d)); }
console.log(`\nSLOT-INDEX: ${out.length - fail} OK · ${fail} FAIL / ${out.length}`);
process.exit(fail ? 1 : 0);
