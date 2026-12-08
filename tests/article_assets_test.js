'use strict';
// كل صفحة مقال تشير إلى صورة غلاف وصورة مشاركة. أي واحدة منهما لو غابت،
// تنكسر معاينة الرابط في واتساب وتليجرام ولينكدإن بلا أن يشتكي أي شيء آخر.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ART = path.join(ROOT, 'public', 'articles');

const missing = [];
const checked = new Set();

for (const slug of fs.readdirSync(ART)) {
  const page = path.join(ART, slug, 'index.html');
  if (!fs.existsSync(page)) continue;
  const html = fs.readFileSync(page, 'utf8');
  const urls = new Set();
  const og = html.match(/og:image"\s+content="[^"]*?(\/img\/[^"?]+)/);
  if (og) urls.add(og[1]);
  const hero = html.match(/<img[^>]+src="(\/img\/[^"?]+)"/);
  if (hero) urls.add(hero[1]);
  for (const u of urls) {
    checked.add(u);
    const file = path.join(ROOT, 'public', u.replace(/^\//, ''));
    if (!fs.existsSync(file)) missing.push(`${slug}: ${u}`);
  }
}

if (missing.length) {
  console.error(`FAIL: ${missing.length} صورة مذكورة في الصفحات وغير موجودة في public/`);
  for (const m of missing.slice(0, 20)) console.error('  ' + m);
  process.exit(1);
}

console.log(`ALL OK: ${checked.size} صورة أغلفة ومشاركة مذكورة في صفحات المقالات وموجودة فعليًا`);
