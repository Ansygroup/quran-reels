/* المولّدات لازم تكون dry-run افتراضيًا: من غير --write مفيش أي ملف بيتكتب.
 * السبب: build_lp/build_blog بيكتبوا فوق صفحات لايف، وواحدة منهم اتكتبت فوقها
 * نسخة أقصر (42KB → 17KB) قبل ما يبقى فيه حرس. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-dry-run-'));
try {
  fs.mkdirSync(path.join(tmp, 'scripts'));
  for (const name of ['build_lp.js', 'build_blog.js', 'site_nav.js', 'write_guard.js'])
    fs.copyFileSync(path.join(root, 'scripts', name), path.join(tmp, 'scripts', name));

  const run = (args) => {
    try { return { code: 0, out: execFileSync(process.execPath, args, { cwd: tmp, encoding: 'utf8', stdio: 'pipe' }) }; }
    catch (e) { return { code: e.status, out: String(e.stdout || '') + String(e.stderr || '') }; }
  };

  const dry = run([path.join(tmp, 'scripts', 'build_lp.js')]);
  assert.equal(dry.code, 0, 'dry-run must exit 0');
  assert.match(dry.out, /dry-run: \d+ ملف كان هيتكتب/, 'dry-run must print the plan');
  assert(!fs.existsSync(path.join(tmp, 'public', 'faq', 'index.html')), 'dry-run must not write any page');

  const dryBlog = run([path.join(tmp, 'scripts', 'build_blog.js')]);
  assert.equal(dryBlog.code, 0, 'blog dry-run must exit 0');
  assert(!fs.existsSync(path.join(tmp, 'public', 'blog', 'index.html')), 'blog dry-run must not write the hub');

  const wet = run([path.join(tmp, 'scripts', 'build_lp.js'), '--write']);
  assert.equal(wet.code, 0, '--write must succeed on a clean tree');
  assert(fs.existsSync(path.join(tmp, 'public', 'faq', 'index.html')), '--write must write the page');

  /* ومع --write، الناتج الأقصر من 80% بيتحفظ في .new مش فوق الأصل */
  const page = path.join(tmp, 'public', 'faq', 'index.html');
  const real = fs.readFileSync(page, 'utf8');
  fs.writeFileSync(page, real + '<!-- padding -->'.repeat(4000));
  const blocked = run([path.join(tmp, 'scripts', 'build_lp.js'), '--write']);
  assert.equal(blocked.code, 1, 'shrunken output must exit non-zero');
  assert.match(blocked.out, /BLOCK public\/faq\/index\.html/, 'blocked file must be named');
  assert(fs.readFileSync(page, 'utf8').includes('<!-- padding -->'), 'the existing page must stay untouched');
  assert(fs.existsSync(page + '.new'), 'the new output must land in .new');

  console.log('ALL OK: generators are dry-run by default, write only with --write, and block shrunken output');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
