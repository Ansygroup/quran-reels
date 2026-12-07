/* يزود رقم نسخة كاش الـService Worker قبل كل نشر.
   من غيره الموقع بيخدم ملفات JS قديمة بعد النشر، فالإصلاحات ما توصلش للمستخدم. */
const fs = require("node:fs");
const p = "public/sw.js";
const s = fs.readFileSync(p, "utf8");
const m = s.match(/const CACHE = "qr-v(\d+)"/);
if (!m) { console.error("sw.js: CACHE version not found"); process.exit(1); }
const next = Number(m[1]) + 1;
fs.writeFileSync(p, s.replace(m[0], `const CACHE = "qr-v${next}"`));
console.log(`sw cache: qr-v${m[1]} → qr-v${next}`);
