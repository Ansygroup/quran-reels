const { chromium } = require("/tmp/qr/node_modules/playwright");
const fs = require("fs");

const PAGES = [
  ["/articles/morning-evening-adhkar-ar/", "ar"],
  ["/articles/zakat-egp-calculator/", "ar"],
  ["/articles/tahajjud-how-to-ar/", "ar"],
  ["/en/articles/quran-khatma-30-days/", "en"],
  ["/en/articles/witr-prayer-guide/", "en"],
  ["/en/articles/qibla-compass-accuracy/", "en"],
];
const BASE = "https://quranreels.chatora.us.ci";
const MODE = process.argv[2] || "after"; // after | legacy (legacy = 800 variant disabled, like before the fix)
const THROTTLE = process.argv[3] !== "fast";

(async () => {
  const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const out = [];
  for (const [p, lang] of PAGES) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    if (MODE === "legacy") {
      await page.route(/\/img\/articles\/[a-z0-9-]+-800\.jpg$/, (route) => route.continue({ url: route.request().url().replace(/-800\.jpg$/, ".jpg") }));
    }
    const cdp = await ctx.newCDPSession(page);
    if (THROTTLE) {
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: Math.round((1.6 * 1024 * 1024) / 8), uploadThroughput: Math.round((750 * 1024) / 8) });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    }
    let heroBytes = 0, heroUrl = "";
    page.on("response", async (r) => {
      if (r.request().resourceType() !== "image") return;
      const u = r.url();
      if (!u.includes("/img/articles/")) return;
      const len = Number(r.headers()["content-length"] || 0);
      const buf = len ? null : await r.body().catch(() => null);
      heroBytes = len || (buf ? buf.length : 0);
      heroUrl = u.split("/").pop();
    });
    await page.addInitScript(() => {
      window.__lcp = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    });
    await page.goto(BASE + p + "?cb=" + Math.random().toString(36).slice(2), { waitUntil: "load", timeout: 90000 });
    await page.waitForTimeout(2000);
    const m = await page.evaluate(() => ({ lcp: window.__lcp, total: performance.getEntriesByType("resource").reduce((s, r) => s + (r.transferSize || 0), 0) }));
    out.push({ page: p, mode: MODE, throttled: THROTTLE, lcp: Math.round(m.lcp), heroKB: Math.round(heroBytes / 1024), hero: heroUrl, totalKB: Math.round(m.total / 1024) });
    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync(`/tmp/lcp_${MODE}.json`, JSON.stringify(out, null, 1));
  for (const r of out) console.log(r.page.padEnd(42), "LCP", String(r.lcp).padStart(5), "ms | hero", String(r.heroKB).padStart(4), "KB", r.hero, "| total", r.totalKB, "KB");
})();
