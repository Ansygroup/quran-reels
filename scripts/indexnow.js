"use strict";
/* indexnow.js — إبلاغ محركات البحث (Bing/Yandex/Seznam) بالروابط المتغيّرة عبر IndexNow.
   المفتاح ملف عام في جذر الموقع: public/<key>.txt ومحتواه المفتاح نفسه.
   الاستخدام: node scripts/indexnow.js            → كل روابط السايت ماب
              node scripts/indexnow.js /ar/zakat/ /articles/x/  → روابط محددة */
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const HOST = "quranreels.chatora.us.ci";

const keyFile = fs.readdirSync(PUBLIC).find(f => /^[a-f0-9]{32}\.txt$/.test(f));
if (!keyFile) { console.error("no IndexNow key file in public/"); process.exit(1); }
const key = keyFile.replace(/\.txt$/, "");

let urls = process.argv.slice(2).filter(Boolean).map(u => u.startsWith("http") ? u : "https://" + HOST + (u.startsWith("/") ? u : "/" + u));
if (!urls.length) {
  for (const f of ["sitemap.xml", "sitemap-pages.xml"]) {
    const p = path.join(PUBLIC, f);
    if (!fs.existsSync(p)) continue;
    for (const m of fs.readFileSync(p, "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)) urls.push(m[1].trim());
  }
}
urls = [...new Set(urls)].slice(0, 10000);
console.log("key", key, "· urls", urls.length);

(async () => {
  const body = { host: HOST, key, keyLocation: "https://" + HOST + "/" + keyFile, urlList: urls };
  const r = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  });
  const txt = await r.text();
  console.log("HTTP", r.status, txt.slice(0, 300));
  process.exit(r.ok ? 0 : 1);
})().catch(e => { console.error("FATAL", e.message); process.exit(2); });
