/*
 * اختبار حاسبة المواريث على الموقع الحي — حالات مرجعية محسوبة يدويًا:
 *   A) زوج + أم + أب (بلا فرع): ١/٢ · ١/٣ · ١/٦
 *   B) زوجة + بنت + أب: ١/٨ · ١/٢ · (١/٦ + الباقي ٥/٢٤ = ٣/٨)
 *   C) زوج + أم + بنتان: عول ١٣ → ٣/١٣ · ٢/١٣ · ٨/١٣
 *   D) أم + أب: ١/٣ · ٢/٣
 *   E) ابن + أم: ١/٦ · ٥/٦
 *   F) زوج + أم + بنت (باقٍ بلا عاصب) → لازم ترفض الحساب
 *   G) حفيد محدد → لازم ترفض الحساب
 * Usage: node tests/mawarith_test.js   (BASE افتراضيًا الموقع الحي)
 */
let pw;
try { pw = require("playwright"); } catch { pw = require("playwright-core"); }
const fs = require("fs");
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const launchOpts = { args: ["--no-sandbox", "--disable-dev-shm-usage"] };
if (CHROME && fs.existsSync(CHROME)) launchOpts.executablePath = CHROME;
const BASE = (process.env.BASE || "https://quranreels.chatora.us.ci").replace(/\/+$/, "");
const ar2en = s => String(s).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));

(async () => {
  const browser = await pw.chromium.launch(launchOpts);
  const page = await browser.newPage({ viewport: { width: 1280, height: 1100 } });
  const results = [];
  const add = (name, pass, detail) => results.push({ name, pass, detail: String(detail).slice(0, 110) });

  await page.goto(BASE + "/#/tool/mawarith", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#toolMount [data-spouse]", { timeout: 25000 });

  const setup = cfg => page.evaluate(cfg => {
    const q = s => document.querySelector(`#toolMount ${s}`);
    const fire = e => { e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); };
    const sel = q("[data-spouse]"); sel.value = cfg.spouse || "none"; fire(sel);
    for (const k of ["father", "mother", "gson", "sib"]) {
      const el = q(`[data-${k}]`); el.checked = !!cfg[k]; fire(el);
    }
    if (cfg.wives !== undefined) { const w = q("[data-wives]"); w.value = String(cfg.wives); fire(w); }
    for (const k of ["sons", "daus", "estate"]) {
      const el = q(`[data-${k}]`); el.value = String(cfg[k] ?? 0); fire(el);
    }
  }, cfg);
  const out = async () => ar2en(await page.evaluate(() => document.querySelector("#toolMount [data-out]").innerText));

  // A
  await setup({ spouse: "husband", father: true, mother: true, estate: 120000 });
  let t = await out();
  add("A زوج 1/2 = 60,000", /1\/2/.test(t) && /60,000/.test(t), t.replace(/\n/g, " | "));
  add("A أم 1/3 = 40,000", /1\/3/.test(t) && /40,000/.test(t), "");
  add("A أب الباقي 1/6 = 20,000", /1\/6/.test(t) && /20,000/.test(t), "");

  // B
  await setup({ spouse: "wife", father: true, daus: 1, estate: 120000 });
  t = await out();
  add("B زوجة 1/8 = 15,000", /1\/8/.test(t) && /15,000/.test(t), t.replace(/\n/g, " | "));
  add("B بنت 1/2 = 60,000", /1\/2/.test(t) && /60,000/.test(t), "");
  add("B أب 1/6 = 20,000 + الباقي 5/24 = 25,000", /1\/6/.test(t) && /20,000/.test(t) && /5\/24/.test(t) && /25,000/.test(t), "");

  // C — عول
  await setup({ spouse: "husband", mother: true, daus: 2, estate: 130000 });
  t = await out();
  add("C زوج 3/13 = 30,000", /3\/13/.test(t) && /30,000/.test(t), t.replace(/\n/g, " | "));
  add("C أم 2/13 = 20,000", /2\/13/.test(t) && /20,000/.test(t), "");
  add("C بنتان 8/13 = 80,000", /8\/13/.test(t) && /80,000/.test(t), "");
  add("C مكتوب إن المسألة عالت", /عالت/.test(t), "");

  // D
  await setup({ mother: true, father: true, estate: 90000 });
  t = await out();
  add("D أم 1/3 = 30,000", /1\/3/.test(t) && /30,000/.test(t), t.replace(/\n/g, " | "));
  add("D أب 2/3 = 60,000", /2\/3/.test(t) && /60,000/.test(t), "");

  // E
  await setup({ mother: true, sons: 1, estate: 120000 });
  t = await out();
  add("E أم 1/6 = 20,000", /1\/6/.test(t) && /20,000/.test(t), t.replace(/\n/g, " | "));
  add("E ابن الباقي 5/6 = 100,000", /5\/6/.test(t) && /100,000/.test(t), "");

  // E2 — زوجتان + أم + أب: الثمن/الربع يقسم، وكل زوجة نصيبها
  await setup({ spouse: "wife", wives: 2, mother: true, father: true, estate: 120000 });
  t = await out();
  add("E2 زوجتان: المجموع 1/4 = 30,000", /1\/4/.test(t) && /30,000/.test(t), t.replace(/\n/g, " | "));
  add("E2 نصيب كل زوجة 1/8 = 15,000", /1\/8/.test(t) && /15,000/.test(t), "");
  add("E2 أم 1/3 = 40,000", /1\/3/.test(t) && /40,000/.test(t), "");
  add("E2 أب الباقي 5/12 = 50,000", /5\/12/.test(t) && /50,000/.test(t), "");

  // F — باقٍ بلا عاصب
  await setup({ spouse: "husband", mother: true, daus: 1, estate: 120000 });
  t = await out();
  add("F ترفض الحساب (باقٍ بلا عاصب)", /راجع عالم/.test(t) && !/\d{2},\d{3}/.test(t), t.replace(/\n/g, " | "));

  // G — حفيد
  await setup({ father: true, gson: true, estate: 120000 });
  t = await out();
  add("G ترفض الحساب (حفيد غير مدعوم)", /راجع عالم/.test(t), t.replace(/\n/g, " | "));

  await setup({ spouse: "husband", mother: true, father: true, estate: 120000 });
  await page.screenshot({ path: "/downloads/mawarith-case-a.png" });

  await browser.close();
  let ok = 0, fail = 0;
  for (const r of results) {
    if (r.pass) { ok++; console.log("OK   " + r.name + (r.detail ? "  · " + r.detail : "")); }
    else { fail++; console.log("FAIL " + r.name + "  · " + r.detail); }
  }
  console.log(`\nMAWARITH: ${ok} OK · ${fail} FAIL / ${results.length}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("FATAL:", e.message); process.exit(2); });
