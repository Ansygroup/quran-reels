# المولّدات — قواعد التشغيل

## build_posts.js (مكتبة /articles/)
- المصدر الوحيد لصفحات المكتبة. يكتب `public/articles/<slug>/index.html` + `/articles/index.html` + بوابات المحاور.
- يحتاج `node scripts/gen_engine.js` أولًا (`posts/out/` مش متتبَّع في git).
- **الفهرسة جزء من المولّد**: أي slug في `public/keep-articles.json` يخرج `index, follow`، وأي slug خارجه يخرج `noindex, follow`.
  لا تُعِد `<meta name="robots" content="index, follow">` هارد-كود في القالب.
- سطور الاعتماد (archive.org + CC BY 4.0) جزء من فوتر المولّد. لا تُضاف بتمريرة خارجية.
- 8,012 صفحة منشورة اتولدت قبل إضافة الـnav و`articles.css` الخارجي؛ إعادة توليدها تغيير شكلي على مكتبة noindex كاملة. القرار (٧ ديسمبر ٢٠٢٦): مؤجَّل لحد ما موقف أدسنس يبان.

## keep-articles.json (قائمة الفهرسة)
- يُبنى بـ`node scripts/build_keep_list.js` = كل slug في `content/articles/` فقط.
- `content/keep-base.json` (٣٠٠ صفحة قوالب قديمة) **مستبعَد بقصد**: هي الصفحات التي جاءت منها مشكلة أدسنس، وتبقى noindex.
- **حادثة ٧ ديسمبر ٢٠٢٦**: القائمة كانت قديمة على ٢٥ slug بينما ٣٣ مقالًا منشورًا. تشغيل `apply_noindex.js` مرة واحدة كان سيجعل ٧ مقالات منشورة ومفهرسة `noindex`. الحماية الآن: `apply_noindex.js` يشغّل `check_keep_list.js` أولًا ويفشل لو فيه slug منشور ناقص، ونفس الفحص في CI.

## ترتيب النشر المعتاد
`node scripts/build_keep_list.js` → `node scripts/build_editorial.js` → `node scripts/build_sitemap.js` → `node scripts/apply_noindex.js --check` (لازم 0) → commit/push → deploy.
