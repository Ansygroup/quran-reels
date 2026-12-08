/* نسخ الأصول من مصدر واحد: public/js/versions.js.
 * العطل اللي كشفه: app.js كان بيطلب tools-b.js?v=4 وtools-c.js?v=5 والـsw بيكاش
 * ?v=5 و?v=3، فالكاش بيفوت الملفين والأدوات مش مغطّاة أوفلاين. الرقمين لازم
 * ييجوا من خريطة واحدة، وأي انحراف يتكشف هنا مش عند المستخدم. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const pub = path.join(root, 'public');
const read = (p) => fs.readFileSync(path.join(pub, p), 'utf8');

const sandbox = { self: {} };
vm.createContext(sandbox);
vm.runInContext(read('js/versions.js'), sandbox);
const V = sandbox.self.QR_VERSIONS;
assert(V && typeof V === 'object', 'versions.js must define self.QR_VERSIONS');

const html = read('index.html');
const app = read('js/app.js');
const sw = read('sw.js');

/* 1) كل ملف js/css في public/ له نسخة في الخريطة (ما عدا ملف الخريطة نفسه والـsw) */
const assets = [];
for (const dir of ['js', 'css']) {
  for (const f of fs.readdirSync(path.join(pub, dir))) {
    if (!/\.(js|css)$/.test(f)) continue;
    if (dir === 'js' && (f === 'versions.js' || f === 'sw.js')) continue;
    assets.push(`${dir}/${f}`);
  }
}
for (const a of assets) assert(V[a], `missing version for ${a} in js/versions.js`);
assert(V['manifest.json'], 'missing version for manifest.json');
assert(V['css/style.css'], 'missing version for css/style.css');

/* 2) وسوم index.html مطابقة للخريطة */
const tags = [...html.matchAll(/<script src="js\/([^"?]+)\?v=(\d+)" defer><\/script>/g)];
assert(tags.length >= 8, `index.html should load the app scripts, found ${tags.length}`);
for (const [, name, ver] of tags) {
  if (name === 'versions.js') continue;
  assert.equal(V[`js/${name}`], ver, `index.html loads js/${name}?v=${ver} but versions.js says ?v=${V[`js/${name}`]}`);
}
for (const [, name, ver] of [...html.matchAll(/href="css\/([^"?]+)\.css\?v=(\d+)"/g)]) {
  assert.equal(V[`css/${name}.css`], ver, `index.html loads css/${name}.css?v=${ver} but versions.js says ?v=${V[`css/${name}.css`]}`);
}
assert(/<script src="js\/versions\.js\?v=\d+" defer><\/script>/.test(html), 'index.html must load js/versions.js before app.js');
assert(html.indexOf('js/versions.js') < html.indexOf('js/app.js'), 'versions.js must come before app.js');

/* 3) app.js وsw.js بياخدوا النسخ من الخريطة، مش أرقام مكتوبة بإيد */
assert(/self\.QR_VERSIONS/.test(app), 'app.js must read self.QR_VERSIONS');
assert(/importScripts\("\/js\/versions\.js"\)/.test(sw), 'sw.js must importScripts js/versions.js');
assert(/self\.QR_VERSIONS/.test(sw), 'sw.js must read self.QR_VERSIONS');
for (const name of ['tools-a.js', 'tools-b.js', 'tools-c.js']) {
  assert(!new RegExp(`${name.replace('.', '\\.')}\\?v=`).test(app), `app.js must not hardcode a version for ${name}`);
}
assert(!/\/js\/[a-z-]+\.js\?v=\d/.test(sw), 'sw.js must not hardcode js versions in SHELL');
/* الكاش بمفتاح المسار: بدون كده أي ?v= مختلف بيفوّت الكاش (style.css ١٩ مقابل ٣) */
assert(/new Request\(url\.origin \+ url\.pathname\)/.test(sw), 'sw.js must cache static assets by pathname, ignoring ?v=');

/* 4) مفيش ملف js/css في الريبو مش محمّل من أي مكان */
const referenced = new Set();
for (const [, name] of [...html.matchAll(/(?:src|href)="(?:\.\/)?js\/([^"?]+)/g)]) referenced.add(`js/${name}`);
for (const m of sw.matchAll(/v\("(\/js\/[^"]+)"\)/g)) referenced.add(m[1].replace(/^\//, ''));
for (const m of app.matchAll(/"(js\/[a-z-]+\.js)"/g)) referenced.add(m[1]);
/* صفحة الحساب: بتحمّل js/account.js بوسم script، وهو بيستورد js/autopilot-ui.js ديناميكيًا */
const acctPage = read('account/index.html');
for (const [, name] of [...acctPage.matchAll(/<script src="\/js\/([^"?]+)/g)]) referenced.add(`js/${name}`);
for (const m of read('js/account.js').matchAll(/import\("\/(js\/[^"?]+)/g)) referenced.add(m[1]);
for (const a of assets) {
  if (a.endsWith('.css')) continue; // css يُحمَّل من صفحات HTML مختلفة، مش من index.html بس
  assert(referenced.has(a), `${a} exists but nothing loads it (dead asset)`);
}

console.log(`ALL OK: ${assets.length} assets versioned from one map, index.html/app.js/sw.js agree, no dead js files`);
