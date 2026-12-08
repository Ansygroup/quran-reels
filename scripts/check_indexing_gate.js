#!/usr/bin/env node
/* ============================================================
 * بوابة الفهرسة — تفشل النشر إذا كان أي مقال على القرص خارج الخريطة
 * ------------------------------------------------------------
 * العطل الذي وُلدت بسببه: sitemap.xml المحلي كان 162 رابطًا والصفحات
 * على القرص 197، و17 من 21 مقالًا عربيًا منشورًا لم يكونوا في الخريطة.
 * الموقع الحي كان سليمًا، لكن أي نشر من الريبو كان يُسقطهم من جوجل بصمت.
 *
 * القاعدة: كل صفحة مقال على القرص وقابلة للفهرسة (ليست noindex) يجب أن
 * تكون في sitemap.xml. والصفحات المستثناة بـnoindex تُستثنى عمدًا.
 *
 * التشغيل: node scripts/check_indexing_gate.js
 *   يخرج بـ1 عند أي انحراف، وبـ0 عند المطابقة.
 * ============================================================ */
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const SITE = "https://quranreels.chatora.us.ci";
const MAP = path.join(PUBLIC, "sitemap.xml");

const errs = [];

/* 1) الخريطة يجب أن تطابق القرص (نفس أداة البناء، بوضع الفحص) */
let buildOut = "";
try {
  buildOut = execFileSync(process.execPath, [path.join(ROOT, "scripts", "build_sitemap.js"), "--check"], { encoding: "utf8" });
} catch (e) {
  buildOut = String((e && e.stdout) || (e && e.message) || "");
}
if (!/OK\s+خريطة الموقع/.test(buildOut)) {
  errs.push("sitemap.xml لا تطابق الملفات على القرص — شغّل: node scripts/build_sitemap.js\n" + buildOut.trim());
}

/* 2) كل مقال مُنسَّق (content/articles/*.json) يجب أن يكون صفحته في الخريطة */
const map = fs.existsSync(MAP) ? fs.readFileSync(MAP, "utf8") : "";
const locs = new Set((map.match(/<loc>([^<]+)<\/loc>/g) || []).map((x) => x.replace(/<\/?loc>/g, "")));
const contentDir = path.join(ROOT, "content", "articles");
const curated = fs.existsSync(contentDir) ? fs.readdirSync(contentDir).filter((f) => f.endsWith(".json")) : [];
const missing = [];
for (const f of curated) {
  let a;
  try {
    a = JSON.parse(fs.readFileSync(path.join(contentDir, f), "utf8"));
  } catch (e) {
    errs.push("ملف مقال غير صالح: " + f + " — " + e.message);
    continue;
  }
  const url = SITE + (a.lang === "en" ? "/en/articles/" : "/articles/") + a.slug + "/";
  const page = a.lang === "en" ? path.join(PUBLIC, "en", "articles", a.slug, "index.html") : path.join(PUBLIC, "articles", a.slug, "index.html");
  if (!fs.existsSync(page)) {
    missing.push(a.slug + " (لا صفحة على القرص)");
    continue;
  }
  const html = fs.readFileSync(page, "utf8");
  const noindex = /<meta[^>]+name=["']robots["'][^>]*noindex/i.test(html);
  if (noindex) {
    missing.push(a.slug + " (الصفحة noindex — لا يمكن أن تكون في الخريطة)");
    continue;
  }
  if (!locs.has(url)) missing.push(a.slug + " (" + url + " خارج الخريطة)");
}

if (missing.length) {
  errs.push("مقالات قابلة للفهرسة خارج الخريطة:\n  - " + missing.join("\n  - "));
}

/* خريطة صفحات الموقع (sitemap-pages.xml): تُبنى من المسارات على القرص.
   السبب: كانت قائمة ثابتة باليد، فبعد شيل الـnoindex عن /ar/qibla-direction/
   و/ar/quran-video-maker/ فضلوا بره الخريطة لأن أحدًا لم يتذكّر إضافتهم. */
try {
  execFileSync(process.execPath, [path.join(__dirname, "build_sitemap_pages.js"), "--check"], { stdio: "pipe" });
} catch (e) {
  errs.push("sitemap-pages.xml لا يطابق المسارات على القرص — شغّل: node scripts/build_sitemap_pages.js");
}

if (errs.length) {
  console.error("✗ بوابة الفهرسة: النشر موقوف");
  for (const e of errs) console.error("  " + e);
  process.exit(1);
}
console.log("✓ بوابة الفهرسة: " + curated.length + " مقالًا مُنسَّقًا كلهم في الخريطة، والخريطة تطابق القرص (" + locs.size + " رابطًا)");
