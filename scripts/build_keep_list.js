#!/usr/bin/env node
/* build_keep_list.js — يبني public/keep-articles.json: مصدر واحد لقائمة المقالات المفهرسة.
   = أساس مجمّد (content/keep-base.json، الـ300 القديمة) + كل slug في content/articles/.
   الوركر وbuild_sitemap وapply_noindex بيقروا الملف الناتج، مفيش قائمة هارد-كود في أي مكان.
   التشغيل: node scripts/build_keep_list.js */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const BASE = path.join(ROOT, "content", "keep-base.json");
const CONTENT = path.join(ROOT, "content", "articles");
const OUT = path.join(ROOT, "public", "keep-articles.json");

const base = fs.readFileSync(BASE, "utf8").trim() ? JSON.parse(fs.readFileSync(BASE, "utf8")) : [];
const keep = base.slice();
for (const f of fs.readdirSync(CONTENT).filter((f) => f.endsWith(".json")).sort()) {
  const slug = JSON.parse(fs.readFileSync(path.join(CONTENT, f), "utf8")).slug;
  if (slug && !keep.includes(slug)) keep.push(slug);
}
fs.writeFileSync(OUT, JSON.stringify(keep) + "\n");
console.log("keep-articles.json: " + keep.length + " (" + base.length + " base + " + (keep.length - base.length) + " editorial)");
