'use strict';
/* ============================================================
 * حرس الكتابة للمولّدات (build_lp / build_blog / rebase_url)
 * ------------------------------------------------------------
 * قاعدتان، بالترتيب:
 *  1) dry-run افتراضي: من غير `--write` مفيش أي ملف بيتكتب — بيطبع كل ملف
 *     كان هيتغير وحجمه القديم/الجديد والفرق، والناس تقرر.
 *  2) لو اتمرر `--write`: الملف الموجود ما يتكتبش فوقه بناتج أقل من 80% من
 *     حجمه (المولّد القديم كان بيستبدل صفحة 42KB بصفحة 17KB). بدل الكتابة:
 *     <file>.new + سطر بالفرق + خروج بكود غير صفر.
 * ============================================================ */
const fs = require('node:fs');
const path = require('node:path');

const MIN_RATIO = 0.8;
const WRITE = process.argv.includes('--write');
const blocked = [];
const planned = [];

function guardWrite(file, content) {
  const bytes = Buffer.byteLength(content);
  let existing = null;
  try { existing = fs.statSync(file).size; } catch { existing = null; }
  const rel = path.relative(process.cwd(), file) || file;

  if (!WRITE) {
    const delta = existing === null ? `جديد ${bytes}` : `${existing} → ${bytes} (${bytes - existing >= 0 ? '+' : ''}${bytes - existing})`;
    console.log(`DRY  ${rel}: ${delta}`);
    planned.push(rel);
    return false;
  }

  if (existing !== null && bytes < existing * MIN_RATIO) {
    const alt = file + '.new';
    fs.mkdirSync(path.dirname(alt), { recursive: true });
    fs.writeFileSync(alt, content);
    const pct = Math.round((bytes / existing) * 100);
    console.error(`BLOCK ${rel}: ناتج ${bytes} بايت مقابل ${existing} موجودة (${pct}%) — الفرق ${existing - bytes} بايت. اتكتب في ${path.basename(alt)} ولم يُلمس الأصل.`);
    blocked.push(rel);
    return false;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return true;
}

function finish() {
  if (blocked.length) {
    console.error(`BLOCKED ${blocked.length} ملف لم يُكتب: ${blocked.join(', ')}`);
    console.error('راجع المحتوى: المولّد بينتج نسخة أقصر من اللي على القرص. الحماية في scripts/write_guard.js');
    process.exit(1);
  }
  if (!WRITE) {
    console.log(`\ndry-run: ${planned.length} ملف كان هيتكتب. مفيش حاجة اتكتبت — أضف --write عشان تكتب فعلاً.`);
  }
}

module.exports = { guardWrite, finish, MIN_RATIO, WRITE };
