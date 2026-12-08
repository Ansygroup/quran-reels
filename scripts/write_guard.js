'use strict';
/* ============================================================
 * حرس الكتابة للمولّدات (build_lp / build_blog / rebase_url)
 * ------------------------------------------------------------
 * ليه؟ لأن مولّد قديم كان بيستبدل صفحة لايف طويلة بنسخة أقصر منه
 * (مثال حقيقي: blog/schedule-quran-reels ناتج 3,481 حرف مقابل 19,463 مرفوعة).
 * القاعدة: الملف الموجود ما يتكتبش فوقه بناتج أقل من 80% من حجمه.
 * بدل الكتابة: ناتج في <file>.new + سطر يوضّح الفرق + خروج بكود غير صفر.
 * الحماية دي دائمة، وبتفضل شغالة بعد ما المحتوى يتصلّح.
 * ============================================================ */
const fs = require('node:fs');
const path = require('node:path');

const MIN_RATIO = 0.8;
const blocked = [];

function guardWrite(file, content) {
  const bytes = Buffer.byteLength(content);
  let existing = null;
  try { existing = fs.statSync(file).size; } catch { existing = null; }
  const rel = path.relative(process.cwd(), file) || file;
  if (existing !== null && bytes < existing * MIN_RATIO) {
    const alt = file + '.new';
    fs.writeFileSync(alt, content);
    const pct = Math.round((bytes / existing) * 100);
    console.error(`BLOCK ${rel}: ناتج ${bytes} بايت مقابل ${existing} موجودة (${pct}%) — الفرق ${existing - bytes} بايت. اتكتب في ${path.basename(alt)} ولم يُلمس الأصل.`);
    blocked.push(rel);
    return false;
  }
  fs.writeFileSync(file, content);
  return true;
}

function finish() {
  if (!blocked.length) return;
  console.error(`BLOCKED ${blocked.length} ملف لم يُكتب: ${blocked.join(', ')}`);
  console.error('راجع المحتوى: المولّد بينتج نسخة أقصر من اللي على القرص. الحماية في scripts/write_guard.js');
  process.exit(1);
}

module.exports = { guardWrite, finish, MIN_RATIO };
