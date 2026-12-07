const { chromium } = require("/tmp/qr/node_modules/playwright");

const PAGES = [
  ["/articles/morning-evening-adhkar-ar/", "ar"],
  ["/articles/zakat-egp-calculator/", "ar"],
  ["/articles/tahajjud-how-to-ar/", "ar"],
  ["/en/articles/quran-khatma-30-days/", "en"],
  ["/en/articles/witr-prayer-guide/", "en"],
  ["/en/articles/qibla-compass-accuracy/", "en"],
];
const BASE = "https://quranreels.chatora.us.ci";
const label = process.argv[2] || "before";

(async () => {
  const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const out = [];
  for (const [p, lang] of PAGES) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, bypassCSP: true });
    const page = await ctx.newPage();
    const imgs = [];
    page.on("response", async (r) => {
      const t = r.request().resourceType();
      if (t !== "image") return;
      try {
        const len = Number(r.headers()["content-length"] || 0);
        const buf = len ? null : await r.body().catch(() => null);
        imgs.push({ url: r.url(), bytes: len || (buf ? buf.length : 0), status: r.status() });
      } catch {}
    });
    await page.addInitScript(() => {
      window.__lcp = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) window.__lcp = e.startTime;
      }).observe({ type: "largest-contentful-paint", buffered: true });
    });
    const t0 = Date.now();
    await page.goto(BASE + p + "?cb=" + Math.random().toString(36).slice(2), { waitUntil: "load", timeout: 60000 });
    await page.waitForTimeout(2500);
    const metrics = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] || {};
      const res = performance.getEntriesByType("resource");
      const total = res.reduce((s, r) => s + (r.transferSize || 0), 0);
      const els = [...document.querySelectorAll("img")].map((i) => ({ src: i.currentSrc || i.src, w: i.naturalWidth, h: i.naturalHeight, attrW: i.getAttribute("width"), attrH: i.getAttribute("height"), loading: i.getAttribute("loading"), inArticle: !!i.closest("article") }));
      return { lcp: window.__lcp, fcp: (performance.getEntriesByName("first-contentful-paint")[0] || {}).startTime, dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd, totalBytes: total, imgs: els };
    });
    const bySrc = {};
    for (const i of imgs) bySrc[i.url.split("?")[0]] = { bytes: i.bytes, status: i.status };
    out.push({ page: p, lang, wall: Date.now() - t0, ...metrics, netImgs: bySrc });
    await ctx.close();
  }
  await browser.close();
  console.log(JSON.stringify(out, null, 1));
})();
