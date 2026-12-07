"use strict";
/* add_tool_article_links.js — يضيف بلوك «مقالات عن هذا الموضوع» في صفحات الأدوات،
   وروابط لأدوات مرتبطة. البناء قابل للتكرار: البلوك القديم بيتشال الأول بين علامتين.
   التشغيل: node scripts/add_tool_article_links.js */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const CONTENT = path.join(ROOT, "content", "articles");
const START = "<!-- related-articles:start -->";
const END = "<!-- related-articles:end -->";

/* صفحة الأداة → مقالات حقيقية عن نفس الموضوع + أدوات مرتبطة (روابط مش حشو) */
const MAP = {
  "ar/zakat-calculator": { articles: ["zakat-egp-calculator"], tools: [["/ar/mawarith-calculator/", "حاسبة المواريث"], ["/ar/crypto-zakat/", "زكاة العملات الرقمية"]] },
  "ar/crypto-zakat": { articles: ["zakat-egp-calculator"], tools: [["/ar/zakat-calculator/", "حاسبة الزكاة"]] },
  "ar/mawarith-calculator": { articles: ["zakat-egp-calculator"], tools: [["/ar/zakat-calculator/", "حاسبة الزكاة"]] },
  "ar/kaffara-calculator": { articles: ["zakat-egp-calculator", "tahajjud-how-to-ar"], tools: [["/ar/sawm-tracker/", "متابعة الصيام"]] },
  "ar/prayer-times": { articles: ["wudu-step-by-step-ar", "adhkar-after-salah-ar", "tahajjud-how-to-ar"], tools: [] },
  "ar/qada-salah": { articles: ["tahajjud-how-to-ar", "adhkar-after-salah-ar", "wudu-step-by-step-ar"], tools: [] },
  "ar/sawm-tracker": { articles: ["tahajjud-how-to-ar", "surah-kahf-friday-ar", "khatma-plan-30-days-ar"], tools: [] },
  "ar/quran-khatma": { articles: ["khatma-plan-30-days-ar", "memorize-quran-in-a-year", "easiest-way-to-memorize-quran"], tools: [] },
};

const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const short = (s, n) => { const t = String(s || "").trim(); return t.length > n ? t.slice(0, n - 1).replace(/[\s،,.]+\S*$/, "") + "…" : t; };

const articles = {};
for (const f of fs.readdirSync(CONTENT).filter(f => f.endsWith(".json"))) {
  try { const a = JSON.parse(fs.readFileSync(path.join(CONTENT, f), "utf8")); articles[a.slug] = a; } catch {}
}

let touched = 0, links = 0;
for (const [page, cfg] of Object.entries(MAP)) {
  const file = path.join(PUBLIC, page, "index.html");
  if (!fs.existsSync(file)) { console.log("skip (missing):", page); continue; }
  let html = fs.readFileSync(file, "utf8");
  const s = html.indexOf(START), e = html.indexOf(END);
  if (s >= 0 && e > s) html = html.slice(0, s) + html.slice(e + END.length);
  const items = [];
  for (const slug of cfg.articles) {
    const a = articles[slug];
    if (!a) { console.log("  ! no article json:", slug); continue; }
    const href = a.lang === "en" ? "/en/articles/" + slug + "/" : "/articles/" + slug + "/";
    items.push(`<li><a href="${href}">${esc(a.h1)}</a> — ${esc(short(a.dek, 95))}</li>`);
  }
  for (const [href, name] of cfg.tools) items.push(`<li><a href="${href}">${esc(name)}</a> — أداة مجانية تعمل في متصفحك.</li>`);
  if (!items.length) { console.log("skip (no items):", page); continue; }
  const block = `${START}\n  <section class="lp-sec"><h2>مقالات وأدوات عن هذا الموضوع</h2><ul>${items.join("")}</ul></section>\n  ${END}\n`;
  const at = html.lastIndexOf("</main>");
  if (at < 0) { console.log("skip (no </main>):", page); continue; }
  html = html.slice(0, at) + block + html.slice(at);
  fs.writeFileSync(file, html);
  touched++; links += items.length;
  console.log(`ok ${page}: ${items.length} links`);
}
console.log(`\n${touched} page(s), ${links} link(s)`);
