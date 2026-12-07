#!/usr/bin/env node
/* ============================================================
 * حاجز hreflang
 * ------------------------------------------------------------
 * العطل (٧ ديسمبر ٢٠٢٦): ٢١٥ صفحة كانت بتعلن hreflang، منهم ٢٠١ صفحة noindex
 * (مكتبة القوالب)، و١٤ x-default بيشاوروا على الصفحة الرئيسية بدل نسخة الصفحة،
 * وإشارات بتشاور على صفحات noindex.
 *
 * القاعدة المفروضة هنا (قرار ٧ ديسمبر، بعد مراجعة وكيل المحتوى):
 *   1) الوسوم للأزواج المؤكدة بس — content/hreflang-pairs.json.
 *   2) أي صفحة تانية: صفر وسوم hreflang.
 *   3) x-default = النسخة العربية (العربي جذر الموقع).
 *   4) كل إشارة متبادلة، وكل هدف موجود ومفهرس.
 *   5) صفحة noindex مالهاش hreflang خالص — لا مُرسل ولا مُستقبل.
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

const pages = new Map();
for (const f of walk(PUBLIC)) {
  const src = fs.readFileSync(f, "utf8");
  const m = src.slice(0, 4000).match(/<meta\s+name="robots"[^>]*>/i);
  const noi = (m && /noindex/i.test(m[0])) || listed.has(rel(f));
  const ents = [...src.matchAll(/<link\s+rel=["']alternate["']\s+hreflang=["']([^"']+)["']\s+href=["']([^"']*)["']/g)]
    .map((x) => [x[1], x[2].replace(/^https?:\/\/[^/]+/, "")]);
  if (ents.length || noi) pages.set(rel(f), { noi, ents });
}
const withBlock = [...pages.entries()].filter(([, p]) => p.ents.length);

/* 1) مجموعة الصفحات اللي عليها وسوم = بالظبط صفحات الخريطة */
const allowed = new Set();
for (const p of PAIRS) { allowed.add(p.ar); allowed.add(p.en); }
const extra = withBlock.map(([u]) => u).filter((u) => !allowed.has(u));
const missing = [...allowed].filter((u) => !withBlock.some(([x]) => x === u));
chk(`الوسوم على صفحات الخريطة بس (${PAIRS.length} زوج · ${allowed.size} صفحة · زايد ${extra.length} · ناقص ${missing.length})`,
  extra.length === 0 && missing.length === 0, [...extra.slice(0, 3), ...missing.slice(0, 3)].join(", "));

/* 2) ثلاث وسوم بالظبط لكل صفحة من الخريطة */
const wrongCount = withBlock.filter(([u, p]) => allowed.has(u) && p.ents.length !== 3).map(([u, p]) => `${u}=${p.ents.length}`);
chk(`كل صفحة في الخريطة عندها ٣ وسوم (ar · en · x-default) — ${wrongCount.length} مخالف`, wrongCount.length === 0, wrongCount.slice(0, 3).join(", "));

/* 3) noindex ممنوع يبعت أو يستقبل */
const noindexSends = withBlock.filter(([, p]) => p.noi).map(([u]) => u);
const noindexRecv = [];
for (const [u, p] of withBlock) for (const [lang, t] of p.ents) {
  const tp = pages.get(t);
  if ((tp && tp.noi) || listed.has(t)) noindexRecv.push(`${u} [${lang}] -> ${t}`);
}
chk(`مفيش صفحة noindex بتبعت hreflang (${noindexSends.length})`, noindexSends.length === 0, noindexSends.slice(0, 3).join(", "));
chk(`مفيش صفحة noindex بتستقبل hreflang (${noindexRecv.length})`, noindexRecv.length === 0, noindexRecv.slice(0, 3).join(", "));

/* 4) x-default = العربي، والتبادل */
const badX = [], badBack = [], badTarget = [];
for (const [u, p] of withBlock) {
  const has = new Map(p.ents);
  const ar = has.get("ar");
  if (!has.has("x-default")) badX.push(u + " (مفيش)");
  else if (has.get("x-default") !== ar) badX.push(`${u} -> ${has.get("x-default")} بدل ${ar}`);
  for (const [lang, t] of p.ents) {
    if (!fileOf(t)) { badTarget.push(`${u} [${lang}] -> ${t}`); continue; }
    if (lang !== "x-default" && t !== u) {
      const tp = pages.get(t);
      if (!(tp && tp.ents.some(([, t2]) => t2 === u))) badBack.push(`${u} [${lang}] -> ${t}`);
    }
  }
}
chk(`x-default بيشاور على النسخة العربية (${badX.length} مخالف)`, badX.length === 0, badX.slice(0, 3).join(" · "));
chk(`كل إشارة متبادلة (${badBack.length} من طرف واحد)`, badBack.length === 0, badBack.slice(0, 3).join(" · "));
chk(`كل هدف موجود على القرص (${badTarget.length} مفقود)`, badTarget.length === 0, badTarget.slice(0, 3).join(" · "));

console.log(errs.length ? `ERRORS ${errs.length}` : `ALL OK (${pass} checks)`);
process.exit(errs.length ? 1 : 0);
