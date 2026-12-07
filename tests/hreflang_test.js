#!/usr/bin/env node
/* ============================================================
 * حاجز hreflang
 * ------------------------------------------------------------
 * العطل (٧ ديسمبر ٢٠٢٦): ٢١٥ صفحة كانت بتعلن hreflang، منهم ٢٠١ صفحة noindex
 * (مكتبة القوالب)، و١٤ x-default بيشاوروا على الصفحة الرئيسية بدل نسخة الصفحة،
 * وإشارات بتشاور على صفحات noindex.
 *
 * القاعدة المفروضة هنا:
 *   1) الخريطة الكاملة في content/hreflang-pairs.json، والفلترة تلقائية:
 *      أي زوج طرفه مفقود أو noindex بيسقط بالكامل (الطرفين من غير وسوم).
 *   2) الأزواج المطبّقة: كل صفحة عليها ٣ وسوم (ar · en · x-default).
 *   3) x-default = النسخة العربية من نفس الصفحة.
 *   4) كل إشارة متبادلة، وكل هدف موجود ومفهرس.
 *   5) أي صفحة برة الخريطة المطبّقة: صفر وسوم — ودي تشمل الـnoindex كلها.
 *
 * التشغيل: node tests/hreflang_test.js
 * ============================================================ */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const SKIP = new Set(["node_modules", ".vercel", "img", "fonts", "data", "css", "js"]);
const LIST = path.join(ROOT, "content", "noindex-paths.json");
const listed = new Set(fs.existsSync(LIST) ? JSON.parse(fs.readFileSync(LIST, "utf8")) : []);
const PAIRS_FILE = path.join(ROOT, "content", "hreflang-pairs.json");
const PAIRS = fs.existsSync(PAIRS_FILE) ? JSON.parse(fs.readFileSync(PAIRS_FILE, "utf8")) : [];

let pass = 0;
const errs = [];
const ok = (m) => { pass++; console.log("OK   " + m); };
const fail = (m) => { errs.push(m); console.log("FAIL " + m); };
const chk = (n, c, x = "") => (c ? ok(n) : fail(n + (x ? " :: " + x : "")));

function walk(d, acc = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(p, acc); }
    else if (e.name.endsWith(".html")) acc.push(p);
  }
  return acc;
}
const rel = (f) => {
  const r = path.relative(PUBLIC, f).split(path.sep).join("/");
  return r === "index.html" ? "/" : "/" + (r.endsWith("/index.html") ? r.slice(0, -"index.html".length) : r);
};
const fileOf = (u) => {
  const f = path.join(PUBLIC, u.replace(/^\//, ""), "index.html");
  return fs.existsSync(f) ? f : null;
};

const noi = new Map();   // urlPath -> bool
const ents = new Map();  // urlPath -> [[lang, urlPath], ...]
for (const f of walk(PUBLIC)) {
  const u = rel(f);
  const src = fs.readFileSync(f, "utf8");
  const m = src.slice(0, 4000).match(/<meta\s+name="robots"[^>]*>/i);
  noi.set(u, (m && /noindex/i.test(m[0])) || listed.has(u));
  const e = [...src.matchAll(/<link\s+rel=["']alternate["']\s+hreflang=["']([^"']+)["']\s+href=["']([^"']*)["']/g)]
    .map((x) => [x[1], x[2].replace(/^https?:\/\/[^/]+/, "")]);
  if (e.length) ents.set(u, e);
}
const isNoi = (u) => { const f = fileOf(u); return f ? !!noi.get(u) : true; };

/* 1) الفلترة نفس منطق السكربت */
const applied = [], dropped = [];
for (const p of PAIRS) {
  const bad = !fileOf(p.ar || "") || !fileOf(p.en || "") || isNoi(p.ar) || isNoi(p.en);
  (bad ? dropped : applied).push(p);
}
const allowed = new Set();
for (const p of applied) { allowed.add(p.ar); allowed.add(p.en); }

/* 2) الوسوم على صفحات الخريطة المطبّقة بس */
const extra = [...ents.keys()].filter((u) => !allowed.has(u));
const missing = [...allowed].filter((u) => !ents.has(u));
chk(`الوسوم على الأزواج المطبّقة بس (${PAIRS.length} في الخريطة · ${applied.length} مطبّق · ${dropped.length} ساقط · زايد ${extra.length} · ناقص ${missing.length})`,
  extra.length === 0 && missing.length === 0, [...extra.slice(0, 3), ...missing.slice(0, 3)].join(", "));

/* 3) الأزواج الساقطة: طرفيها من غير وسوم */
const droppedWithTags = dropped.flatMap((p) => [p.ar, p.en]).filter((u) => ents.has(u));
chk(`الأزواج الساقطة من غير وسوم (${dropped.length} زوج · ${droppedWithTags.length} صفحة عليها وسوم)`,
  droppedWithTags.length === 0, droppedWithTags.slice(0, 3).join(", "));

/* 4) ثلاث وسوم لكل صفحة مطبّقة */
const wrongCount = [...allowed].filter((u) => (ents.get(u) || []).length !== 3).map((u) => `${u}=${(ents.get(u) || []).length}`);
chk(`كل صفحة مطبّقة عندها ٣ وسوم (${wrongCount.length} مخالف)`, wrongCount.length === 0, wrongCount.slice(0, 3).join(", "));

/* 5) noindex ممنوع يبعت أو يستقبل */
const noindexSends = [...ents.keys()].filter((u) => noi.get(u));
const noindexRecv = [];
for (const [u, e] of ents) for (const [lang, t] of e) if (isNoi(t)) noindexRecv.push(`${u} [${lang}] -> ${t}`);
chk(`مفيش صفحة noindex بتبعت hreflang (${noindexSends.length})`, noindexSends.length === 0, noindexSends.slice(0, 3).join(", "));
chk(`مفيش صفحة noindex بتستقبل hreflang (${noindexRecv.length})`, noindexRecv.length === 0, noindexRecv.slice(0, 3).join(", "));

/* 6) x-default = العربي، والتبادل */
const badX = [], badBack = [], badTarget = [];
for (const [u, e] of ents) {
  const has = new Map(e);
  if (!has.has("x-default")) badX.push(u + " (مفيش)");
  else if (has.get("x-default") !== has.get("ar")) badX.push(`${u} -> ${has.get("x-default")} بدل ${has.get("ar")}`);
  for (const [lang, t] of e) {
    if (!fileOf(t)) { badTarget.push(`${u} [${lang}] -> ${t}`); continue; }
    if (lang !== "x-default" && t !== u) {
      const back = ents.get(t);
      if (!(back && back.some(([, t2]) => t2 === u))) badBack.push(`${u} [${lang}] -> ${t}`);
    }
  }
}
chk(`x-default بيشاور على النسخة العربية (${badX.length} مخالف)`, badX.length === 0, badX.slice(0, 3).join(" · "));
chk(`كل إشارة متبادلة (${badBack.length} من طرف واحد)`, badBack.length === 0, badBack.slice(0, 3).join(" · "));
chk(`كل هدف موجود على القرص (${badTarget.length} مفقود)`, badTarget.length === 0, badTarget.slice(0, 3).join(" · "));

console.log(`مطبّق: ${allowed.size} صفحة × ٣ = ${allowed.size * 3} وسم · ساقط: ${dropped.map((p) => p.ar).join(", ") || "مفيش"}`);
console.log(errs.length ? `ERRORS ${errs.length}` : `ALL OK (${pass} checks)`);
process.exit(errs.length ? 1 : 0);
