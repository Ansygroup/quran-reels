/*
 * اختبار نصاب الزكاة على الموقع الحي — الحالتان المرجعيتان:
 *   A) ١٠٠ غرام عيار ٢١ بسعر ٦٠٠٠ للغرام ← صافي ذهب خالص ٨٧٫٥ غ · قيمة ٦٠٠٬٠٠٠ · زكاة ١٥٬٠٠٠ · تجب
 *   B) ٥٠٬٠٠٠ نقدًا ونصاب فضة ٥٩٥×١٠٠ = ٥٩٬٥٠٠ ← تحت النصاب ← لا زكاة
 * Usage: node tests/zakat_nisab_test.js            (BASE افتراضيًا الموقع الحي)
 */
let pw;
try { pw = require("playwright"); } catch { pw = require("playwright-core"); }
const fs = require("fs");
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const launchOpts = { args: ["--no-sandbox", "--disable-dev-shm-usage"] };
if (CHROME && fs.existsSync(CHROME)) launchOpts.executablePath = CHROME;
const BASE = (process.env.BASE || "https://quranreels.chatora.us.ci").replace(/\/+$/, "");
const num = s => { const m = String(s).replace(/[^\d.]/g, ""); return m ? parseFloat(m) : NaN; };
/* آخر رقم في النص (النصاب بيجي بصيغة «٥٩٥ غ فضة × 100 = 59,500 ج.م») */
const lastNum = s => { const m = String(s).match(/([\d][\d,]*(?:\.\d+)?)(?![\d,]*\d)/g); return m && m.length ? parseFloat(m[m.length - 1].replace(/,/g, "")) : NaN; };

(async () => {
  const browser = await pw.chromium.launch(launchOpts);
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const results = [];
  const add = (name, pass, detail) => results.push({ name, pass, detail: String(detail).slice(0, 90) });

  await page.goto(BASE + "/#/tool/zakat", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#toolMount [data-gold]", { timeout: 25000 });
  const setV = (sel, v) => page.evaluate(([sel, v]) => {
    const e = document.querySelector(`#toolMount ${sel}`);
    if (!e) throw new Error("missing " + sel);
    e.value = v;
    e.dispatchEvent(new Event("input", { bubbles: true }));
    e.dispatchEvent(new Event("change", { bubbles: true }));
  }, [sel, v]);
  const read = () => page.evaluate(() => {
    const t = s => (document.querySelector(`#toolMount ${s}`)?.textContent || "").trim();
    const v = s => (document.querySelector(`#toolMount ${s}`)?.value || "").trim();
    return { total: t("[data-total]"), zakat: t("[data-zakat]"), verdict: t("[data-verdict]"), nisab: v("[data-nisab]"), pure: t("[data-pure]") };
  });

  await setV("[data-nisabmode]", "gold");
  await setV("[data-karat]", "21");
  await setV("[data-gold]", "100");
  await setV("[data-goldp]", "6000");
  await setV("[data-cash]", "0");
  await setV("[data-silverp]", "0");
  const a = await read();
  add("A صافي الذهب = 87.5 غ", Math.abs(num(a.pure) - 87.5) < 0.01, a.pure);
  add("A الوعاء = 600,000", num(a.total) === 600000, a.total);
  add("A الزكاة = 15,000", num(a.zakat) === 15000, a.zakat);
  add("A الحكم = تجب", /تجب/.test(a.verdict) && !/لا زكاة/.test(a.verdict), a.verdict);
  add("A النصاب = 85 × سعر عيار 24 = 582,857.14", Math.abs(lastNum(a.nisab) - 582857.14) < 0.01, a.nisab);
  await page.screenshot({ path: "/downloads/zakat-case-a.png" });

  await setV("[data-nisabmode]", "silver");
  await setV("[data-gold]", "0");
  await setV("[data-goldp]", "0");
  await setV("[data-cash]", "50000");
  await setV("[data-silverp]", "100");
  const b = await read();
  add("B النصاب = 595 × 100 = 59,500", lastNum(b.nisab) === 59500, b.nisab);
  add("B الوعاء = 50,000", num(b.total) === 50000, b.total);
  add("B الحكم = لا زكاة", /لا زكاة/.test(b.verdict), b.verdict);
  add("B الزكاة المعروضة = 0", num(b.zakat) === 0, b.zakat);
  await page.screenshot({ path: "/downloads/zakat-case-b.png" });

  await page.goto(BASE + "/ar/zakat-calculator/", { waitUntil: "domcontentloaded" });
  const html = await page.content();
  add("الكوبي فيه ٥٩٥", /595|٥٩٥/.test(html), "");
  add("الكوبي مبقى فيه «85غ فضة»", !/85\s*غ\s*فضة|85\s*غرام\s*فضة|85\s*غرامًا من الفضة/.test(html), "");
  add("الكوبي فيه نصاب الذهب 85", /85\s*غ\s*ذهب|٨٥\s*غرامًا من الذهب/.test(html), "");
  await page.screenshot({ path: "/downloads/zakat-landing.png", fullPage: true });

  await browser.close();
  let ok = 0, fail = 0;
  for (const r of results) {
    if (r.pass) { ok++; console.log("OK   " + r.name + "  · " + r.detail); }
    else { fail++; console.log("FAIL " + r.name + "  · " + r.detail); }
  }
  console.log(`\nZAKAT: ${ok} OK · ${fail} FAIL / ${results.length}`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("FATAL:", e.message); process.exit(2); });
