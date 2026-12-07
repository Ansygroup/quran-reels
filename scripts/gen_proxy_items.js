#!/usr/bin/env node
/* يولّد public/proxy-items.json — أسماء items أرشيف الإنترنت المسموح بيها في /proxy،
   مستخرجة من كتالوج القرّاء في public/js/data.js. قائمة بالاسم، مفيش wildcard.
   التشغيل: node scripts/gen_proxy_items.js [--check] */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "public", "js", "data.js");
const OUT = path.join(ROOT, "public", "proxy-items.json");
const CHECK = process.argv.includes("--check");

const src = fs.readFileSync(SRC, "utf8");
const items = new Set();
for (const m of src.matchAll(/https:\/\/archive\.org\/download\/(dhikr-alhuda-[a-z0-9-]+)\//g)) items.add(m[1]);
const list = [...items].sort();
if (!list.length) { console.error("gen_proxy_items: مفيش items — اتأكد من data.js"); process.exit(1); }

if (CHECK) {
  const cur = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : [];
  const same = cur.length === list.length && cur.every((v, i) => v === list[i]);
  if (!same) { console.error(`gen_proxy_items: proxy-items.json قديم (${cur.length} مقابل ${list.length}) — شغّل السكربت`); process.exit(1); }
  console.log(`OK   proxy-items.json مطابق (${list.length} item)`);
} else {
  fs.writeFileSync(OUT, JSON.stringify(list, null, 0) + "\n");
  console.log(`✓ كُتب public/proxy-items.json: ${list.length} item`);
}
