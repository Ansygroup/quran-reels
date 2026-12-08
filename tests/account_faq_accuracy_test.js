/* Home FAQ: displayed copy must agree with structured data and current limits. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const data=fs.readFileSync('public/js/data.js','utf8'),html=fs.readFileSync('public/index.html','utf8'),sw=fs.readFileSync('public/sw.js','utf8');
const ctx=vm.createContext({});vm.runInContext(data,ctx);const pairs=vm.runInContext('FAQ',ctx);
const scripts=[...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1]));
const ld=scripts.find(x=>x['@type']==='FAQPage');assert(ld);const visible=new Map(pairs);
for(const q of ld.mainEntity){assert(visible.has(q.name),`structured FAQ is absent from displayed FAQ: ${q.name}`);assert.equal(q.acceptedAnswer.text,visible.get(q.name),`FAQ text differs for ${q.name}`)}
const get=q=>{assert(visible.has(q),q);return visible.get(q)};
assert.match(get('هل أحتاج تسجيل حساب أو تثبيت برنامج؟'),/مفيش ربط قنوات ولا نشر من داخل الموقع/);
assert.match(get('على أي منصات أنشر الفيديو؟'),/الجدولة تتظبط من داخل المنصة/);
/* المواعيد مش رقم ثابت: بتتحسب من per_day وstart_hour وtz — نقراها من نفس مصدر الحقيقة */
const sched=fs.readFileSync('src/autopilot/schedule.mjs','utf8');
for(const k of ['per_day','start_hour','tz','slotHours'])assert(sched.includes(k),`schedule source must define ${k}`);
/* المنتج بقى أداة متصفح فقط: أي إجابة تعد الزائر بنشر تلقائي أو ربط قنوات بتبقى وعدًا مش موجود */
const auto=get('هل يمكن للموقع أن ينشر فيديوهاتي تلقائيًا؟');
assert.match(auto,/مفيش ربط قنوات ومفيش نشر تلقائي/,'answer must say there is no auto publishing');
assert.match(auto,/ترفعه وتجدوله بنفسك/,'answer must say the user uploads and schedules');
assert.match(get('كيف أربط قناتي بيوتيوب أو المنصات؟'),/مفيش ربط قنوات/,'linking answer must deny channel linking');
assert.match(get('هل ربط حساباتي آمن؟'),/مفيش ربط حسابات/,'account answer must deny account linking');
for (const [q,a] of pairs) assert.doesNotMatch(a,/لوحة الحساب|بيرفع الفيديوهات|النشر من داخل الموقع يعتمد|وقت البداية اللي تختارهم/,`FAQ promises a removed feature: ${q}`);
for(const q of ['هل بياناتي محفوظة عندكم؟','هل ربط حساباتي آمن؟'])assert.doesNotMatch(get(q),/الخادم فقط|ولا تظهر في أي استجابة|تُحذف فورًا|تُحذف بضغطة/);
/* نسخ الأصول بقت من خريطة واحدة (public/js/versions.js): نتأكد إن نسخة data.js
 * في index.html هي نفسها اللي الخريطة بتديها للـsw، بدل مطابقة نص في sw.js. */
const ver=(html.match(/js\/data\.js\?v=(\d+)/)||[])[1];
const vmVersions=require('node:vm').createContext({self:{}});
require('node:vm').runInContext(fs.readFileSync('public/js/versions.js','utf8'),vmVersions);
assert(ver&&vmVersions.self.QR_VERSIONS['js/data.js']===ver,`service worker must cache the same data version (index.html ?v=${ver}, map ?v=${vmVersions.self.QR_VERSIONS['js/data.js']})`);
assert(/importScripts\("\/js\/versions\.js"\)/.test(sw),'service worker must read the shared version map');
console.log('ALL OK: displayed and structured FAQ agree that the tool is browser-only: no account, no channel linking, no auto publishing');
