/* indexnow_new.js — يبعت IndexNow للروابط الجديدة بس، ويحتفظ بحالة آخر إرسال.

   ليه: الإرسال اليدوي معناه إن كل مقال جديد بيستنى حد يفتكر. السكربت ده بيقارن
   روابط الخريطة المحلية بحالة محفوظة في data/indexnow-state.json، وبيبعت الجديد بس.

   الاستخدام:
     node scripts/indexnow_new.mjs            → يبعت الجديد ويحدّث الحالة
     node scripts/indexnow_new.mjs --dry      → يقول الجديد من غير ما يبعت
     node scripts/indexnow_new.mjs --seed     → يسجّل كل روابط الخريطة كمرسلة من غير إرسال

   مفتاح IndexNow مش سر: منشور على الموقع نفسه في /<key>.txt. */

import fs from "node:fs";
import path from "node:path";

const HOST = "quranreels.chatora.us.ci";
const KEY = "2887ebf67a7f3fadaccdc7ce8d0a26eb";
const STATE = "data/indexnow-state.json";
const SITEMAPS = ["public/sitemap.xml", "public/sitemap-pages.xml"];

const args = new Set(process.argv.slice(2));
const dry = args.has("--dry");
const seed = args.has("--seed");

/* الخريطة الحيّة الأول (ده اللي محركات البحث بتقراه)، والملفات المحلية fallback. */
async function sitemapUrls() {
  const urls = new Set();
  for (const p of ["sitemap.xml", "sitemap-pages.xml"]) {
    try {
      const r = await fetch(`https://${HOST}/${p}`, { headers: { "user-agent": "quranreels-indexnow/1" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const xml = await r.text();
      for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) urls.add(m[1].trim());
    } catch (e) {
      for (const f of SITEMAPS) {
        if (!f.endsWith(p) || !fs.existsSync(f)) continue;
        const xml = fs.readFileSync(f, "utf8");
        for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) urls.add(m[1].trim());
      }
    }
  }
  return [...urls].sort();
}

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE, "utf8"));
    return { urls: new Set(s.urls || []), last_run: s.last_run || null };
  } catch {
    return { urls: new Set(), last_run: null };
  }
}

function saveState(urls) {
  fs.mkdirSync(path.dirname(STATE), { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify({
    note: "روابط اتُبعتت لـIndexNow. السكربت scripts/indexnow_new.js هو اللي بيكتب الملف ده.",
    last_run: new Date().toISOString(),
    count: urls.size,
    urls: [...urls].sort(),
  }, null, 1) + "\n");
}

const all = await sitemapUrls();
if (!all.length) { console.error("مفيش روابط في الخريطة المحلية."); process.exit(1); }

if (seed) {
  saveState(new Set(all));
  console.log(`seed: سجّلت ${all.length} رابط كمرسل، مفيش إرسال.`);
  process.exit(0);
}

const state = loadState();
const fresh = all.filter(u => !state.urls.has(u));
console.log(`روابط الخريطة: ${all.length} · مرسلة قبل كده: ${state.urls.size} · جديدة: ${fresh.length}`);
if (!fresh.length) { console.log("مفيش جديد — مفيش إرسال."); process.exit(0); }
if (dry) { fresh.slice(0, 20).forEach(u => console.log("  ", u)); process.exit(0); }

const body = JSON.stringify({
  host: HOST,
  key: KEY,
  keyLocation: `https://${HOST}/${KEY}.txt`,
  urlList: fresh.slice(0, 10000),
});

const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "content-type": "application/json; charset=utf-8" },
  body,
});
console.log(`IndexNow HTTP ${res.status} لـ${Math.min(fresh.length, 10000)} رابط`);
if (res.status !== 200 && res.status !== 202) {
  const t = await res.text().catch(() => "");
  console.error("اترفض:", t.slice(0, 300));
  process.exit(1);
}
for (const u of fresh) state.urls.add(u);
saveState(state.urls);
console.log(`الحالة اتحدّثت: ${state.urls.size} رابط.`);
