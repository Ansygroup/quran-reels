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

/* ملف مفتاح مخصص: public/indexnow-key.txt ومحتواه المفتاح (32 حرفًا hex) */
const keyFile = "indexnow-key.txt";
const keyPath = path.join(PUBLIC, keyFile);
if (!fs.existsSync(keyPath)) { console.error("missing public/" + keyFile); process.exit(1); }
const key = fs.readFileSync(keyPath, "utf8").trim();
if (!/^[a-f0-9]{8,128}$/i.test(key)) { console.error("bad IndexNow key in public/" + keyFile); process.exit(1); }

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

/* المحركات بتتحقق من المسار الافتراضي /<key>.txt — لازم الملف يكون متاح هناك */
const defaultKeyPath = path.join(PUBLIC, key + ".txt");
if (!fs.existsSync(defaultKeyPath) || fs.readFileSync(defaultKeyPath, "utf8").trim() !== key) {
  fs.writeFileSync(defaultKeyPath, key);
  console.log("wrote public/" + key + ".txt");
}

(async () => {
  const body = { host: HOST, key, keyLocation: "https://" + HOST + "/" + key + ".txt", urlList: urls };
  const r = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  });
  const txt = await r.text();
  console.log("HTTP", r.status, txt.slice(0, 300));
  process.exit(r.ok ? 0 : 1);
})().catch(e => { console.error("FATAL", e.message); process.exit(2); });
