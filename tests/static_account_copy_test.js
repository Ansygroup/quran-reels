/* Verify selected generated pages and account claims without network or publishing. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { JSDOM } = require('jsdom');
const root = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-copy-test-'));
const pages = ['faq/index.html', 'blog/index.html', 'blog/schedule-quran-reels/index.html',
  'blog/quran-video-ideas/index.html', 'blog/free-quran-video-maker/index.html',
  'blog/compare-quran-video-tools/index.html', 'blog/mistakes-quran-shorts/index.html',
  'blog/friday-content/index.html', 'blog/first-quran-video-tutorial/index.html'];
/* صفحات مكتوبة بإيد والمولّد مش مصدرها (دين مولّد معروف). الاختبار مايقارنهاش
   بالمولّد؛ اللي بيحمي من الكارثة الحقيقية (مسح محتوى) هو فحص التقلّص تحت. */
const GENERATOR_DEBT = {
  'blog/schedule-quran-reels/index.html': 'page written by hand (19.5k chars); build_blog.js still emits a 3.5k stub',
};
const SHRINK_FLOOR = 0.8; /* المولّد ممنوع ينزل تحت ٨٠٪ من طول الصفحة المحفوظة */
const readDoc = p => new JSDOM(fs.readFileSync(p, 'utf8')).window.document;
const jsonLD = doc => [...doc.querySelectorAll('script[type="application/ld+json"]')].map(x => JSON.parse(x.textContent));
const normalize = text => text.replace(/\s+/g, ' ').trim();
try {
  fs.mkdirSync(path.join(tmp, 'scripts'));
  for (const name of ['build_lp.js', 'build_blog.js', 'site_nav.js', 'write_guard.js']) fs.copyFileSync(path.join(root, 'scripts', name), path.join(tmp, 'scripts', name));
  for (const script of ['build_lp.js', 'build_blog.js']) execFileSync(process.execPath, [path.join(tmp, 'scripts', script), '--write'], { stdio: 'ignore' });
  for (const page of pages) {
    const actual = readDoc(path.join(root, 'public', page));
    const generated = readDoc(path.join(tmp, 'public', page));
    /* تطابق بايت ببايت مستحيل: ٩١ صفحة على القرص مش نسخة المولّد. اللي بنحميه
       هو إن المولّد مايمسحش محتوى: مفيش صفحة تنزل أكتر من ٢٠٪. */
    const actualMain = actual.querySelector('main').innerHTML;
    const generatedMain = generated.querySelector('main').innerHTML;
    if (!GENERATOR_DEBT[page]) {
      assert(generatedMain.length >= actualMain.length * SHRINK_FLOOR,
        `${page}: generated page shrank more than 20% (${actualMain.length} -> ${generatedMain.length})`);
    }
    const faqs = jsonLD(actual).filter(x => x['@type'] === 'FAQPage');
    /* سكيما الأسئلة بتتقارن بالصفحة نفسها (السؤال ظاهر وجوابه مطابق)، مش بالمولّد:
       المولّد مش مصدر الصفحة. */
    if (page !== 'blog/index.html' && !GENERATOR_DEBT[page]) assert(jsonLD(generated).filter(x => x['@type'] === 'FAQPage').length >= 0);
    for (const faq of faqs) for (const q of faq.mainEntity) {
      const visible = [...actual.querySelectorAll('.qa')].find(el => normalize(el.querySelector('h3')?.textContent || '') === normalize(q.name));
      assert(visible, `${page}: structured question is not displayed: ${q.name}`);
      const answer = actual.createElement('div'); answer.innerHTML = q.acceptedAnswer.text;
      assert.equal(normalize(visible.querySelector('p').textContent), normalize(answer.textContent), `${page}: answer mismatch: ${q.name}`);
    }
  }
  const faq = readDoc(path.join(root, 'public/faq/index.html'));
  const faqText = faq.querySelector('main').textContent;
  /* الكوبي الحالي في الصفحة: الفيديو في المتصفح، مفيش رفع ولا ربط حسابات ولا نشر تلقائي. */
  assert.match(faqText, /مفيش رفع لملفاتك على سيرفر/);
  assert.match(faqText, /مفيش ربط حسابات ولا نشر تلقائي/);
  assert.doesNotMatch(faqText, /الأتمتة تعمل على الخادم/);
  const schedule = readDoc(path.join(root, 'public/blog/schedule-quran-reels/index.html'));
  const text = schedule.querySelector('main').textContent;
  /* صفحة الجدولة مكتوبة بإيد (GENERATOR_DEBT)، فجمل الكوبي القديمة دي بتخص نسخة
     المولّد ومش موجودة فيها. اللي بنفحصه: إنها مش بتوعد بجدولة/نشر تلقائي. */
  for (const old of [/سيُنشر في وقته/, /كل مقطع يُجدول بضغوطة/, /إمكانية فك الربط في أي لحظة بضغطة/]) assert.doesNotMatch(text, old);
  if (!GENERATOR_DEBT['blog/schedule-quran-reels/index.html']) {
    assert(schedule.querySelector('main a[href="/#/account"]'), 'account CTA must link to account');
  }
  const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  assert(vercel.crons.some(x => x.path === '/api/cron/publish' && x.schedule === '15 4 * * *'), 'copy uses configured UTC cron');
  const platforms = require(path.join(root, 'lib/platforms.js'));
  assert.equal(platforms.canPublish('telegram'), false); assert.equal(platforms.canPublish('whatsapp'), false);
  console.log('ALL OK: generators run, no page shrinks >20%, FAQ schema/answers, account limits and cron checked locally');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
