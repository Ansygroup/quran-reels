"use strict";
/* build_hubs.js — صفحات المحاور (hub) لكل عنقود مقالات.
   الشروط: النص وحده ٤٠٠ كلمة على الأقل، ومفيش محور بأقل من ٣ مقالات موجودة فعلًا،
   وكل رابط في القائمة لازم تكون صفحته موجودة (نستبعد الناقص قبل الكتابة).
   التشغيل: node scripts/build_hubs.js */
const fs = require("fs");
const path = require("path");
const { hdrNav } = require("./site_nav.js");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const CONTENT = path.join(ROOT, "content", "articles");
const ORIGIN = "https://quranreels.chatora.us.ci";
const ICON = "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%3E%3Crect width='64' height='64' rx='16' fill='%23050f0c'/%3E%3C/svg%3E";

const articles = {};
for (const f of fs.readdirSync(CONTENT).filter(f => f.endsWith(".json"))) {
  try { const a = JSON.parse(fs.readFileSync(path.join(CONTENT, f), "utf8")); articles[a.slug] = a; } catch {}
}
const pagePath = a => (a.lang === "en" ? "/en/articles/" : "/articles/") + a.slug + "/";
const exists = p => fs.existsSync(path.join(PUBLIC, p, "index.html"));

const HUBS = [
  {
    slug: "salah", base: "ar", lang: "ar", dir: "rtl",
    title: "الصلاة والطهارة والأذكار: مسار واحد من الوضوء إلى قيام الليل",
    desc: "مسار يجمع الوضوء ومواقيت الصلاة وأذكار ما بعد الصلاة وقيام الليل والاستخارة في مقالات مرتبة، مع أداة مواقيت مجانية تعمل في المتصفح.",
    h1: "الصلاة والطهارة والأذكار: مسار واحد من الوضوء إلى قيام الليل",
    covers: "المسار مقسّم على أربع مراحل بالترتيب الذي يقع به العمل في يومك. الأولى الطهارة: صفة الوضوء وما هو فرض وما هو سنة، لأن أكثر الأخطاء في الصلاة تبدأ قبلها. الثانية الوقت: كيف تُحسب مواقيت الفجر والعشاء في مدينتك بلا تقويم قديم محفوظ في صورة. الثالثة الأذكار: ما يُقال بعد السلام، وعدده، والفرق بين الذكر المفرد والمزدوج. الرابعة النوافل: قيام الليل من ركعتين، والاستخارة، وسنة الفجر. لو كنت تعيد التعلم من البداية فابدأ من أول مقال واقرأ بالترتيب، ولو كانت عندك مشكلة واحدة معروفة فافتح مقالها مباشرة.",
    lead: "الصلاة أول ما يُسأل عنه العبد، وأكثر ما يحتاج فيه الناس تفاصيل صغيرة لا يجدونها مجموعة في مكان واحد: كيف يتوضأ، ومتى يدخل الوقت في مدينته، وماذا يقول بعد السلام، وكيف يبدأ قيام الليل من الصفر. هذه الصفحة تجمع مقالات العنقود في مسار واحد: الطهارة أولًا، ثم الوقت، ثم الأذكار، ثم النوافل. اقرأها بالترتيب لو كنت تبدأ من جديد، أو افتح المقال الذي تحتاجه مباشرة. كل مقال هنا مكتوب ليعمل بلا حساب ولا تسجيل، ومعه أداة مجانية تعمل في متصفحك.",
    mistakesTitle: "أشهر ثلاثة أخطاء",
    mistakes: [
      "الاعتماد على مواقيت مدينة أخرى أو على تقويم لم تُضبط طريقة حسابه. الفجر والعشاء تحديدًا يتحركان بحسب طريقة الحساب والارتفاع، فخذ المواقيت من مصدر يضبط إحداثياتك وطريقة الحساب، لا من صورة محفوظة من رمضان الماضي.",
      "أذكار ما بعد الصلاة تُترك أو تُعدّ خطأ. الترتيب والعدد هما موضع الخطأ غالبًا، ومن عدّ بلا تنظيم نسي واحدة أو زاد واحدة، والمقال يفصّل العدد والترتيب وأخطاء العدّ.",
      "تصوّر أن قيام الليل يحتاج عددًا محددًا أو يبدأ بسور طويلة. الأدنى ركعتان، والبداية بركعتين ثابتتين أفضل من خطة كبيرة تُترك في الأسبوع الأول.",
      "خطأ رابع عملي: صلاة الاستخارة تُصلّى قبل أن تستقر على أمر، لا بعده تبريرًا لقرار اتُّخذ.",
    ],
    toolTitle: "كيف تستخدم الأداة صح",
    tool: "أداة مواقيت الصلاة تحسب الأوقات لإحداثياتك أنت، ومعها إعداد لطريقة الحساب ومذهب العصر. اضبط المدينة أولًا، ثم راجع الفجر والعشاء تحديدًا، وأعد الضبط لو سافرت. لا تحفظ الأوقات من صفحة مدينة أخرى.",
    scholarTitle: "إمتى تراجع عالمًا",
    scholar: "الأداة تحسب ولا تفتي. لو كانت مسألتك عن فوائت سنوات، أو جمع بين صلاتين في سفر، أو حكم تارك الصلاة، أو شكّ في طهارة، فاسأل من تثق بعلمه.",
    stepsTitle: "خطوات تبدأ بها اليوم",
    steps: [
      "ابدأ بالوضوء: راجع الفروض والترتيب قبل السنن، لأن الخطأ في الفرض يبطل الصلاة كلها.",
      "اضبط مواقيت مدينتك مرة واحدة في الأداة، واكتب وقت الفجر والعشاء ليومك، فهما الوقتان اللذان يتغيران أكثر من غيرهما.",
      "بعد كل صلاة، اقرأ الأذكار بالترتيب المكتوب، ولا تعدّها من الذاكرة بلا ضبط، فالعدد هو موضع الخطأ.",
      "خصص ركعتين ثابتتين في الليل قبل أن تخطط لقيام طويل، فالثبات أنفع من الكم.",
      "لو أردت الاستخارة، صلّها قبل أن تقرر، وادعُ بالدعاء المأثور كاملًا بلا اختصار.",
    ],
    faq: [
      ["هل أوقات الأداة تصلح لكل مدن مصر؟", "لا. اضبط مدينتك، فالفروق بين المحافظات تصل دقائق في الفجر والعشاء، وهي دقائق تفصل بين الإجزاء والإعادة."],
      ["أنا مسافر، ما الذي يتغير؟", "المواقيت تُضبط من جديد على موقعك، ومسائل الجمع والقصر تُراجع فيها أهل العلم لأنها تختلف بحسب المسافة والمدة."],
      ["هل أذكار ما بعد الصلاة واجبة؟", "هي سنة مؤكدة، وتركها لا يبطل الصلاة، لكن المداومة عليها من تمام العمل، والعدد والترتيب مذكوران في المقال المفصّل."],
      ["لماذا يختلف عدد كل ذكر؟", "بعض الأذكار تُقال مرة، وبعضها ثلاث وثلاثون، والخلط بينهما أشهر خطأ في العدّ. المقال يفصّل كل ذكر بعدده، والعدّ من الذاكرة بلا ضبط هو أول ما يضيع."],
    ],
    toolHref: "/ar/prayer-times/", toolLabel: "افتح مواقيت الصلاة",
    slugs: ["wudu-step-by-step-ar", "adhkar-after-salah-ar", "tahajjud-how-to-ar", "istikhara-guide-ar", "morning-evening-adhkar-ar", "surah-kahf-friday-ar"],
    links: [["/ar/islamic-tools/", "كل الأدوات"], ["/ar/qibla/", "اتجاه القبلة"], ["/ar/hijri-date/", "التاريخ الهجري"], ["/articles/", "كل المقالات"]],
  },
  {
    slug: "hifz", base: "ar", lang: "ar", dir: "rtl",
    title: "الحفظ والتلاوة: خطة تُقاس بالأرقام لا بالنية",
    desc: "مسار الحفظ والمراجعة والختمة: خطة سنة، وأسهل الطرق، وحفظ الأطفال، وختمة ٣٠ يومًا، مع أداة خطة ختمة تحسب صفحاتك اليومية.",
    h1: "الحفظ والتلاوة: خطة تُقاس بالأرقام لا بالنية",
    covers: "المسار مبني على حساب لا على حماس. يبدأ بمقارنة الطرق المعروفة في الحفظ حتى تختار طريقتك بتجربة قصيرة، ثم ينتقل إلى الحساب نفسه: كم صفحة في اليوم، وكم يوم يحتاج الختم في سنة أو في ثلاثين يومًا، وكيف تُراجع ما حفظت حتى لا يضيع. بعد الحساب يأتي ما يُبنى عليه: التجويد الذي تحتاجه في التلاوة، والقارئ الذي تسمعه وتقلده، وخطة الأطفال لو كنت تحفّظ غيرك. لا تحتاج أن تقرأ المقالات كلها: ابدأ بمقال الحساب، ثم اختر ما ينقصك أنت. وكل مقال هنا يفترض أنك تبدأ من الصفر، ويعمل بلا حساب ولا تسجيل.",
    lead: "من يحفظ القرآن يحتاج ثلاثة أشياء لا رابع لها: خطة بأرقام، ومراجعة ثابتة، وقارئ يسمعه. أكثر ما يتعثر فيه الناس ليس الحفظ نفسه، بل الحساب: كم صفحة في اليوم، وكم يوم في السنة، وما الذي يُراجع ومتى. هذه الصفحة تجمع مقالات العنقود في مسار واحد يبدأ من الحساب وينتهي بختمة تُنجَز.",
    mistakesTitle: "أشهر ثلاثة أخطاء",
    mistakes: [
      "خطة بلا حساب. المصحف ٦٠٤ صفحات، وسنة الحفظ ٥٢ أسبوعًا، ومن يقول «سأحفظ في سنة» بلا قسمة لا يعرف أين هو بعد شهر.",
      "الحفظ بلا مراجعة. المراجعة نصف العمل لا زيادة عليه، ومن حفظ صفحة كل يوم بلا مراجعة يفقد في الشهر أكثر مما كسب.",
      "تغيير الطريقة كل أسبوع. الطريقة التي تُترك بعد أسبوع ليست طريقة، والمقارنة بين الطرق تنتهي بتجربة واحدة تُجرَّب ثلاثة أيام قبل الحكم.",
    ],
    toolTitle: "كيف تستخدم الأداة صح",
    tool: "أداة خطة الختمة تحوّل هدفك إلى صفحات يومية على ٦٠٤ صفحات، وتُظهر لك ما بقي بالأرقام. أدخل عدد الأيام أو الصفحات، ثم التزم بالرقم الذي يطلع، وعدّل الهدف لا التزامك.",
    scholarTitle: "إمتى تراجع عالمًا أو معلمًا",
    scholar: "في التجويد والأحكام لا يكفي الحساب. لو كنت تتعلم التلاوة من الصفر فأنت تحتاج معلمًا يسمعك، والأداة تحسب الوقت لا تصحح النطق. والزم رواية واحدة في التسميع حتى لا تختلط عليك الأوجه، واسأل عن أحكام التجويد التي تلتبس عليك في قراءتك أنت، لا في الأمثلة العامة.",
    stepsTitle: "خطوات تبدأ بها اليوم",
    steps: [
      "احسب قبل أن تحفظ: ٦٠٤ صفحات ÷ عدد الأيام = صفحاتك اليومية، واكتب الرقم على ورقة.",
      "اختر وقتًا ثابتًا في اليوم لا يقل عن عشرين دقيقة، قبل الفجر أو بعده، واجعله غير قابل للتفاوض.",
      "اجعل لكل يوم ورد مراجعة، وأقلّه ضعف الجديد، فالمراجعة هي التي تُبقي المحفوظ.",
      "اسمع من قارئ واحد ثابت، لا من خمسة، فالإيقاع الواحد يثبّت الحفظ ويقلل التردد.",
      "خصص يومًا في الأسبوع بلا جديد، للمراجعة وحدها، ولا تعتبره راحة بل جزءًا من الخطة.",
    ],
    faq: [
      ["كم أحتاج يوميًا لأحفظ القرآن في سنة؟", "٦٠٤ صفحات ÷ ٣٦٥ يومًا ≈ صفحة وثلثان في اليوم. وهذا يحتاج وقتًا لا يقل عن ساعة للحفظ وحدها، قبل وقت المراجعة."],
      ["أبدأ بالقصار أم بالبقرة؟", "أكثر الخطط نجاحًا تبدأ بما تحفظه بسهولة وتُثبته، ثم تتدرج في الطول، لأن البداية السهلة تصنع عادة، والعادة تصنع الختمة."],
      ["ما الفرق بين الحفظ والمراجعة؟", "الحفظ يبني، والمراجعة تحفظ ما بُني. والخطط الجدية تجعل وقت المراجعة نصف الوقت أو أكثر، لا فاصلًا قصيرًا في آخره."],
      ["هل أستطيع الحفظ بلا معلم؟", "يمكنك حفظ النص وحده، لكن التلاوة الصحيحة تحتاج من يسمعك ولو مرة في الأسبوع. الحفظ بلا تصحيح نطق يثبّت الخطأ، وتصحيحه بعد سنوات أصعب من تعلمه صحيحًا من البداية."],
      ["ماذا أفعل لو انقطعت أسبوعًا؟", "لا تبدأ من جديد ولا تحاول تعويض كل شيء في يوم واحد. ارجع لآخر صفحة متقنة، ثم أكمل بالخطة نفسها بعد تعديل عدد الصفحات على ما بقي من الأيام."],
    ],
    toolHref: "/ar/quran-khatma/", toolLabel: "افتح خطة الختمة",
    slugs: ["memorize-quran-in-a-year", "easiest-way-to-memorize-quran", "quran-for-kids-memorization", "khatma-plan-30-days-ar", "best-quran-reciters-guide", "calm-quran-for-sleep", "tajweed-for-beginners-ar"],
    links: [["/ar/islamic-tools/", "كل الأدوات"], ["/ar/quran-radio/", "إذاعة القرآن"], ["/ar/reciters/", "القرّاء"], ["/articles/", "كل المقالات"]],
  },
  {
    slug: "quran-video", base: "en", lang: "en", dir: "ltr",
    title: "Making Quran videos: the parts that actually decide the result",
    desc: "A path through Quran video work: recitation rights, build, export specs, captions and platform limits, with a free browser tool.",
    h1: "Making Quran videos: the parts that actually decide the result",
    covers: "The path runs in the order the work actually fails. Rights come first: which recitation you may use, what the licence allows, and what the platforms do with a clip that carries someone else's audio. Build comes second: the first video from a text you already have, the free route that needs no account, and the editing pass that fixes what a first attempt always gets wrong. Export comes third: the dimensions, bitrate and length that survive an upload without going soft or getting cropped. Captions and translation come last, because a video that travels needs text a viewer can read with the sound off. Read the rights and build pieces before you open an editor, and jump straight to the rest when that step is what you are stuck on.",
    lead: "Most Quran video guides start with the editor and end with the export, and skip the two decisions that shape everything: which recitation you may use, and what the file must contain to survive being uploaded. This page collects the articles in one path: rights first, then the build, then the export, then the caption and the platform. Each article works without an account, and the tool at the end of the page runs in your browser.",
    mistakesTitle: "Three common mistakes",
    mistakes: [
      "Exporting before checking the spec. Codec, resolution, bitrate and audio sample rate decide whether the platform re-encodes your file and softens the recitation. The export article lists what each platform accepts.",
      "Using a recitation without knowing its licence. Attribution is not a formality: check the recording's licence, credit it in the description, and keep the credit when the video is reposted.",
      "Presenting a translation as if it were the Quran. Arabic text and translation must stay visually distinct, and the translation must name its source.",
    ],
    toolTitle: "How to use the tool",
    tool: "The video maker builds a vertical or square clip from a recitation you choose, with the Arabic text and an optional translation, then exports a file you can upload. Pick the recitation first, check the text, then export at the size the platform wants.",
    scholarTitle: "When to ask a scholar",
    scholar: "Wording, translation choice and anything that touches meaning belong to people of knowledge. The tool arranges what you give it, it does not judge the translation.",
    stepsTitle: "Five steps that decide the result",
    steps: [
      "Pick the recitation and write down its licence and source before you open the editor.",
      "Decide the frame first: 9:16 for reels and shorts, 1:1 for feed posts, 16:9 only when the platform asks for it.",
      "Build the clip with the Arabic text on screen, then add the translation on a separate line with its source named.",
      "Export at the spec the platform accepts, then upload a private test copy and listen to it on a phone speaker.",
      "Keep the credit line in the description every time the video is reposted, including on other platforms.",
    ],
    faq: [
      ["Can I use any recitation I find online?", "No. Check the recording's licence first. Many are Creative Commons and require attribution, and others are all rights reserved even when they are easy to download."],
      ["Why does my audio sound worse after upload?", "Usually re-encoding. Export AAC audio at 128 kbps or higher, match the platform's resolution, and avoid exporting a codec the platform will transcode."],
      ["Do I need an account to use the tool?", "No. The tool runs in the browser, keeps nothing on a server, and gives you a file you upload yourself."],
    ],
    toolHref: "/en/quran-video-maker/", toolLabel: "Open the video maker",
    slugs: ["quran-video-export-specs", "quran-reels-generator-guide", "quran-translation-video-guide", "quran-copyright-explained", "quran-video-editing-capcut", "quran-video-how-to-first-video", "quran-video-maker-free-guide"],
    links: [["/en/tools/", "All tools"], ["/en/", "Home"], ["/en/articles/", "All articles"]],
  },
];

const STYLE = `
.lp-hero{padding:54px 6% 26px;text-align:center;border-bottom:1px solid var(--line)}
.lp-hero h1{font-size:clamp(1.6rem,4.2vw,2.4rem);font-weight:900;margin-bottom:12px}
.lp-hero p.lead{max-width:820px;margin:0 auto 18px;color:var(--muted);font-size:1.02rem;line-height:1.95}
.lp-sec{max-width:860px;margin:26px auto;padding:0 6%}
.lp-sec h2{font-size:1.28rem;font-weight:800;margin:26px 0 10px;color:var(--gold-3)}
.lp-sec p,.lp-sec li{line-height:2.05;color:var(--muted);font-size:.97rem}
.lp-sec ul{padding-inline-start:20px}
.hub-list{list-style:none;padding:0;margin:14px 0}
.hub-list li{background:var(--panel);border:1px solid var(--line-2);border-radius:14px;padding:12px 16px;margin:10px 0;line-height:1.9}
.hub-list a{color:var(--gold-3);font-weight:800;text-decoration:none}
.hub-list span{display:block;color:var(--muted);font-size:.9rem;margin-top:4px}
.lp-cta{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:14px}
.lp-links{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin:26px auto;padding:0 6%}
.lp-links a{border:1px solid var(--line-2);border-radius:99px;padding:7px 16px;font-size:.86rem;color:var(--gold-3);text-decoration:none}
.qa{background:var(--panel);border:1px solid var(--line-2);border-inline-start:3px solid rgba(212,175,55,.55);border-radius:14px;padding:2px 20px 10px;margin:10px 0}
.qa h3{font-size:1.02rem;font-weight:800;color:var(--gold-3);margin:14px 0 6px}
.qa p{color:var(--muted);line-height:1.95;font-size:.94rem;margin:0 0 10px}
`;

const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const wordCount = arr => arr.join(" ").trim().split(/\s+/).filter(Boolean).length;

function build(hub) {
  /* القائمة: مقالات موجودة فعلًا فقط (شرط: مفيش رابط 404 في محور) */
  const items = hub.slugs.map(s => articles[s]).filter(a => a && exists(pagePath(a)));
  const missing = hub.slugs.filter(s => !articles[s] || !exists(pagePath(articles[s])));
  const prose = [hub.lead, hub.covers, ...hub.mistakes, hub.tool, hub.scholar, ...hub.steps, ...hub.faq.flat()];
  const words = wordCount(prose);
  if (items.length < 3) { console.log(`skip ${hub.slug}: only ${items.length} live articles`); return null; }
  if (words < 400) { console.log(`skip ${hub.slug}: only ${words} words`); return null; }

  const PUB = "/" + hub.base + "/" + hub.slug + "/";
  const listHtml = items.map(a => `<li><a href="${pagePath(a)}">${esc(a.h1)}</a><span>${esc(a.dek || "")}</span></li>`).join("\n      ");
  const body = `
  <section class="lp-sec">
    <h2>${hub.lang === "en" ? "What this path covers" : "ما يغطيه هذا المسار"}</h2>
    <p>${esc(hub.covers)}</p>
  </section>
  <section class="lp-sec">
    <h2>${esc(hub.mistakesTitle)}</h2>
    <ul>${hub.mistakes.map(m => `<li>${esc(m)}</li>`).join("")}</ul>
  </section>
  <section class="lp-sec">
    <h2>${esc(hub.toolTitle)}</h2>
    <p>${esc(hub.tool)}</p>
    <div class="lp-cta"><a class="btn btn-em" href="${hub.toolHref}">${esc(hub.toolLabel)}</a></div>
  </section>
  <section class="lp-sec">
    <h2>${esc(hub.stepsTitle)}</h2>
    <ol>${hub.steps.map(x => `<li>${esc(x)}</li>`).join("")}</ol>
  </section>
  <section class="lp-sec">
    <h2>${esc(hub.scholarTitle)}</h2>
    <p>${esc(hub.scholar)}</p>
  </section>
  <section class="lp-sec">
    <h2>${hub.lang === "en" ? "Questions people ask" : "أسئلة تتكرر"}</h2>
    ${hub.faq.map(([q, a]) => `<div class="qa"><h3>${esc(q)}</h3><p>${esc(a)}</p></div>`).join("\n    ")}
  </section>
  <section class="lp-sec">
    <h2>${hub.lang === "en" ? "Articles in this path" : "مقالات هذا المسار"}</h2>
    <ul class="hub-list">
      ${listHtml}
    </ul>
  </section>`;

  const html = `<!DOCTYPE html>
<html lang="${hub.lang}" dir="${hub.dir}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${esc(hub.title)} | ${hub.lang === "en" ? "Quran Reels" : "قرآن ريلز"}</title>
<meta name="description" content="${esc(hub.desc)}">
<meta name="robots" content="index, follow, max-image-preview:large">
<link rel="canonical" href="${ORIGIN}${PUB}">
<meta name="google-site-verification" content="IHmoe5QFrC77PbZdh2O0MeZFLIKwg-saA50td32AcQo">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(hub.title)}">
<meta property="og:description" content="${esc(hub.desc)}">
<meta property="og:url" content="${ORIGIN}${PUB}">
<meta property="og:image" content="${ORIGIN}/img/og-cover.jpg?v=2">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#050f0c">
<link rel="icon" href="${ICON}">
<link rel="stylesheet" href="/css/style.css?v=3">
<style>${STYLE}</style>
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"CollectionPage","name":${JSON.stringify(hub.title)},"url":"${ORIGIN}${PUB}","inLanguage":"${hub.lang}","description":${JSON.stringify(hub.desc)},"isPartOf":{"@type":"WebSite","name":"قرآن ريلز","url":"${ORIGIN}/"}}
</script>
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"${hub.lang === "en" ? "Home" : "الرئيسية"}","item":"${ORIGIN}/${hub.lang === "en" ? "en/" : ""}"},{"@type":"ListItem","position":2,"name":${JSON.stringify(hub.h1)},"item":"${ORIGIN}${PUB}"}]}
</script>
</head>
<body>
<div class="topbar">☽ صدقة جارية على نبيّنا محمد ﷺ · الموقع مجاني 100%</div>
<header class="site-header">
  <div class="container header-in">
    <a class="brand" href="/">
      <span class="brand-logo"><svg viewBox="0 0 64 64" fill="none"><path d="M46 10a22 22 0 1 0 7 30A17.5 17.5 0 1 1 46 10z" fill="#1d1403"/><circle cx="49" cy="19" r="3.4" fill="#1d1403"/></svg></span>
      <span>${hub.lang === "en" ? "Quran Reels" : "قرآن ريلز"}<small>${hub.lang === "en" ? "Free Quran video maker" : "صانع فيديو قرآن مجاني"}</small></span>
    </a>
    ${hdrNav(hub.lang)}
    <a class="btn btn-em" href="${hub.toolHref}">${esc(hub.toolLabel)}</a>
  </div>
</header>
<main class="container">
  <section class="lp-hero">
    <h1>${esc(hub.h1)}</h1>
    <p class="lead">${esc(hub.lead)}</p>
    <div class="lp-cta"><a class="btn btn-em" href="${hub.toolHref}">${esc(hub.toolLabel)}</a></div>
  </section>
${body}
  <div class="lp-links">
    ${hub.links.map(([h, t]) => `<a href="${h}">${esc(t)}</a>`).join("\n    ")}
  </div>
</main>
<footer class="footer" style="margin-top:30px">
  <div class="container foot-bottom">
    <span>© 2026 قرآن ريلز — <a href="/" style="color:var(--gold-3)">${hub.lang === "en" ? "Home" : "الصفحة الرئيسية"}</a> · <a href="/articles/" style="color:var(--gold-3)">${hub.lang === "en" ? "Articles" : "المقالات"}</a> · <a href="/about/" style="color:var(--gold-3)">${hub.lang === "en" ? "About" : "عنّا"}</a> · <a href="/privacy/" style="color:var(--gold-3)">${hub.lang === "en" ? "Privacy" : "خصوصية"}</a></span>
    <span>﴿ إِنَّ اللَّهَ مَعَ الصَّابِرِينَ ﴾</span>
  </div>
</footer>
</body>
</html>
`;
  return { html, words, items: items.map(a => pagePath(a)), missing };
}

let built = 0;
for (const hub of HUBS) {
  const r = build(hub);
  if (!r) continue;
  const dir = path.join(PUBLIC, hub.base, hub.slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), r.html);
  built++;
  console.log(`wrote /${hub.base}/${hub.slug}/ · words ${r.words} · links ${r.items.length}${r.missing.length ? " · missing: " + r.missing.join(",") : ""}`);
}
console.log("hubs built:", built);
