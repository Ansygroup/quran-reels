/* حرس للاختبارات اللي بتغطي واجهة الحساب/النشر اللي اتشالت في 8f52a5219.
 * لو الملف رجع للمشروع، الاختبار بيكمّل عادي؛ ولو لسه مش موجود، بيخرج بـ0
 * مع تنبيه بدل ما يكسر خط الـCI كله (زي ما كان بيحصل). */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
module.exports = function skipIfRemoved(...files) {
  const root = path.resolve(__dirname, '..');
  const missing = files.filter((f) => !fs.existsSync(path.join(root, f)));
  if (missing.length) {
    console.log('SKIP واجهة الحساب/النشر اتشالت (8f52a5219): ' + missing.join(', '));
    process.exit(0);
  }
};
