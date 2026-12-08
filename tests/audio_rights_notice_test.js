/* Notices must not imply that the tool grants third-party audio rights.
   بعد 2026-12-07 الموقع بيعرض تلاوات مرخّصة فقط (ذكر الهدى CC BY 4.0 + عاقب عزيز CC0/BY-SA)،
   وصفحة الحساب/النشر التلقائي اتشالت، فمافيش تحذير «لم نتحقق من التراخيص» ولا سكربتات نشر. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const home = fs.readFileSync('public/index.html', 'utf8');
const creator = fs.readFileSync('public/js/creator.js', 'utf8');
const terms = fs.readFileSync('public/terms/index.html', 'utf8');
const sw = fs.readFileSync('public/sw.js', 'utf8');

assert.match(home, /id="selReciter" aria-describedby="reciterRightsNotice"/);
assert.match(home, /id="reciterRightsNotice"[^>]*>[^<]*مرخّصون للنشر وتحقيق الربح/);
assert.match(home, /id="createRightsNotice"[^>]*>[^<]*مرخّصة للنشر/);
assert.match(home, /id="btnCreate"[^>]*aria-describedby="createRightsNotice"/);
assert.match(home, /id="exportRightsNotice"[^>]*>[^<]*CC BY 4\.0/);
assert.match(home, /id="btnDownload"[^>]*aria-describedby="exportRightsNotice"/);
assert.match(home, /id="btnShare"[^>]*aria-describedby="exportRightsNotice"/);
assert.match(creator, /هذه التلاوة مرخّصة للنشر وتحقيق الربح/);

assert.doesNotMatch(home, /لم نتحقق من تراخيص/);
assert.doesNotMatch(home, /js\/publish\.js/);
assert.doesNotMatch(home, /js\/auth\.js/);
assert.doesNotMatch(home, /id="btnSchedule"/);

/* نسخ الأصول من خريطة واحدة (public/js/versions.js) بدل مطابقة نص في sw.js */
const version = (home.match(/js\/creator\.js\?v=(\d+)/) || [])[1];
const vmCtx = require('node:vm').createContext({ self: {} });
require('node:vm').runInContext(fs.readFileSync('public/js/versions.js', 'utf8'), vmCtx);
assert(version && vmCtx.self.QR_VERSIONS['js/creator.js'] === version, 'creator version must match the shared version map');
assert(/importScripts\("\/js\/versions\.js"\)/.test(sw), 'service worker must read the shared version map');

const scripts = [...terms.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
const answer = scripts.find(x => x['@type'] === 'FAQPage').mainEntity.find(x => x.name === 'هل يمكنني استخدام الفيديوهات تجاريًا؟').acceptedAnswer.text;
assert(terms.includes(`<h3>هل يمكنني استخدام الفيديوهات تجاريًا؟</h3><p>${answer}</p>`));
assert.match(answer, /تحقّق من إذن أصحاب الحقوق/);
assert.doesNotMatch(terms, /الفيديوهات والملفات التي تُنتجها من الموقع <b>ملكك أنت<\/b>|نعم، مخرجاتك ملكك/);
console.log('ALL OK: licensed-only rights notices, terms FAQ, and cached creator version');
