#!/usr/bin/env node
/* fix_hreflang.js — hreflang على الموقع كله من خريطة أزواج واحدة.
 *
 * قرار ٧ ديسمبر ٢٠٢٦:
 *   • الخريطة الكاملة في content/hreflang-pairs.json (مقالات + أدوات).
 *   • الفلترة مش يدوية: السكربت بيسقّط أي زوج طرفه مش موجود أو noindex،
 *     وبيطبع لستة الساقطين وسببهم.
 *   • أي صفحة مش داخلة في زوج مطبّق: مفيش hreflang خالص (لا مُرسل ولا مُستقبل).
 *   • x-default = النسخة العربية من نفس الصفحة (العربي جذر الموقع).
 *
 * العطل الذي وُلد بسببه: ٢١٥ صفحة كانت بتعلن hreflang، منهم ٢٠١ noindex،
 * و١٤ x-default بيشاوروا على الصفحة الرئيسية بدل نسخة الصفحة نفسها.
 *
 * التشغيل: node scripts/fix_hreflang.js [--check]
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const ORIGIN = "https://quranreels.chatora.us.ci";
const CHECK = process.argv.includes("--check");
const SKIP = new Set(["node_modules", ".vercel", "img", "fonts", "data", "css", "js"]);

const PAIRS_FILE = path.join(ROOT, "content", "hreflang-pairs.json");
const LIST_FILE = path.join(ROOT, "content", "noindex-paths.json");
const LISTED = new Set(fs.existsSync(LIST_FILE) ? JSON.parse(fs.readFileSync(LIST_FILE, "utf8")) : []);
const PAIRS = fs.existsSync(PAIRS_FILE) ? JSON.parse(fs.readFileSync(PAIRS_FILE, "utf8")) : [];

const HL_RE = /[ \t]*<link\s+rel=["']alternate["']\s+hreflang=["']([^"']+)["']\s+href=["']([^"']*)["']\s*\/?>[ \t]*\n?/g;
const META_RE = /<meta\s+name="robots"[^>]*>/i;

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(p, acc); }
    else if (e.name.endsWith(".html")) acc.push(p);
  }
  return acc;
}
function urlPathOf(file) {
  const rel = path.relative(PUBLIC, file).split(path.sep).join("/");
  if (rel === "index.html") return "/";
  if (rel.endsWith("/index.html")) return "/" + rel.slice(0, -"index.html".length);
  return "/" + rel;
}
function fileOf(u) {
  const f = path.join(PUBLIC, u.replace(/^\//, ""), "index.html");
  return fs.existsSync(f) ? f : null;
}
function isNoindex(file) {
  if (LISTED.has(urlPathOf(file))) return true;
  const m = fs.readFileSync(file, "utf8").slice(0, 4000).match(META_RE);
  return !!(m && /noindex/i.test(m[0]));
}

/* 1) فلترة الخريطة: مفيش قرار يدوي */
const applied = [];
const dropped = [];
for (const p of PAIRS) {
  const arF = fileOf(p.ar || "");
  const enF = fileOf(p.en || "");
  const why = [];
  if (!arF) why.push("مفيش صفحة: " + p.ar);
  else if (isNoindex(arF)) why.push("الطرف العربي noindex: " + p.ar);
  if (!enF) why.push("مفيش صفحة: " + p.en);
  else if (isNoindex(enF)) why.push("الطرف الإنجليزي noindex: " + p.en);
  if (why.length) dropped.push({ pair: p, why });
  else applied.push(p);
}

const want = new Map();
for (const p of applied) {
  want.set(p.ar, new Map([["ar", p.ar], ["en", p.en], ["x-default", p.ar]]));
  want.set(p.en, new Map([["ar", p.ar], ["en", p.en], ["x-default", p.ar]]));
}

/* 2) اكتب أو اشطب */
let setCount = 0, stripCount = 0, changed = 0;
for (const f of walk(PUBLIC)) {
  const u = urlPathOf(f);
  const src = fs.readFileSync(f, "utf8");
  HL_RE.lastIndex = 0;
  const has = HL_RE.test(src);
  const target = want.get(u);
  if (!has && !target) continue;
  const stripped = src.replace(HL_RE, "");
  let next;
  if (target) {
    const block = ["ar", "en", "x-default"]
      .map((lang) => `<link rel="alternate" hreflang="${lang}" href="${ORIGIN}${target.get(lang)}">`)
      .join("\n") + "\n";
    const i = stripped.indexOf("</head>");
    next = stripped.slice(0, i) + block + stripped.slice(i);
    setCount++;
  } else {
    next = stripped;
    stripCount++;
  }
  if (next !== src) {
    changed++;
    if (!CHECK) fs.writeFileSync(f, next);
  }
}

console.log((CHECK ? "[check] " : "") + "hreflang: الخريطة " + PAIRS.length + " زوج · مطبّق " + applied.length +
  " · ساقط " + dropped.length + " · " + want.size + " صفحة عليها وسوم · " + setCount + " صفحة اتظبطت · " +
  stripCount + " صفحة اتشالت منها الوسوم · " + changed + " " + (CHECK ? "محتاجة تغيير" : "اتغيّرت"));
for (const d of dropped) console.log("   ساقط: " + d.pair.ar + " ↔ " + d.pair.en + " — " + d.why.join(" · "));
if (CHECK && changed) process.exit(1);
