/* اختبار العدّاد (صفحات + جلسات + بشر/بوت) في Node بلا Cloudflare، بـD1 مزيّف في الذاكرة. */
import { pvPost, pvStats, injectBeacon, isBot } from "/tmp/qr/src/pv.mjs";
import fs from "node:fs";

let rows = [];            /* [ts, path, ref, eng, s, bot] */
let tableExists = false;
let hasBot = false;
const DB = {
  prepare(sql) {
    const stmt = {
      async run() {
        if (/^CREATE TABLE/i.test(sql)) { tableExists = true; hasBot = true; return { success: true }; }
        if (/^ALTER TABLE/i.test(sql)) { if (/bot/i.test(sql)) hasBot = true; return { success: true }; }
        throw new Error("run() without bind: " + sql);
      },
      bind(...args) {
        return {
          async run() {
            if (/^INSERT/i.test(sql)) {
              if (!tableExists) throw new Error("no such table: pv");
              if (!hasBot) throw new Error("no column: bot");
              rows.push(args);
              return { success: true };
            }
            throw new Error("unexpected sql " + sql);
          },
          async all() {
            if (/SELECT ts, path, ref, s, bot FROM pv/i.test(sql)) {
              if (!hasBot) throw new Error("D1_ERROR: no such column: bot at offset 25: SQLITE_ERROR");
              const since = args[0];
              return {
                results: rows
                  .filter(r => String(r[0]).slice(0, 10) >= since)
                  .map(r => ({ ts: r[0], path: r[1], ref: r[2], s: r[4], bot: r[5] })),
              };
            }
            throw new Error("unexpected all(): " + sql);
          },
        };
      },
    };
    return stmt;
  },
};

const env = { DB };
const mk = (body, ip = "1.2.3.4", ua = "UA-one") => new Request("https://q.example/api/pv", {
  method: "POST",
  headers: { "content-type": "application/json", "cf-connecting-ip": ip, "user-agent": ua },
  body: JSON.stringify(body),
});
/* طلب مزيّف بلا Request: عشان نقدر نحط cf من عندنا */
const fakeReq = (ua, cf, body) => ({
  headers: { get: (k) => (k === "user-agent" ? ua : k === "cf-connecting-ip" ? "1.1.1.1" : null) },
  cf,
  text: async () => JSON.stringify(body),
});

let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n); } };

/* 1) أول كتابة بتفشل (مفيش جدول) وبعدها لازم تنجح */
let r = await pvPost(mk({ p: "/articles/x/", r: "search", e: "google" }), env);
ok(r.status === 204, "first insert creates the table then writes");
ok(rows.length === 1, "row stored");
ok(rows[0][1] === "/articles/x/" && rows[0][2] === "search" && rows[0][3] === "google", "path/ref/engine stored as sent");
ok(rows[0][5] === 0, "a normal browser UA is stored as human (bot=0)");

/* 2) الجلسات: نفس IP ونفس المتصفح = جلسة واحدة */
ok(rows[0][4] === 1, "first hit starts a session (s=1)");
await pvPost(mk({ p: "/articles/y/", r: "internal" }), env);
ok(rows.at(-1)[4] === 0, "second hit from same ip+ua is the same session (s=0)");
await pvPost(mk({ p: "/articles/z/", r: "direct" }, "1.2.3.4", "UA-two"), env);
ok(rows.at(-1)[4] === 1, "different user-agent starts a new session");
await pvPost(mk({ p: "/articles/w/", r: "direct" }, "9.9.9.9", "UA-one"), env);
ok(rows.at(-1)[4] === 1, "different ip starts a new session");

/* 3) التحقق من المدخلات */
r = await pvPost(mk({ p: "no-slash", r: "search" }), env);
ok(r.status === 400, "path without leading / rejected");
r = await pvPost(mk({ p: "/x/", r: "hacker", e: "GOOGLE<script>" }), env);
ok(r.status === 204, "unknown ref accepted and normalised");
ok(rows.at(-1)[2] === "direct", "unknown ref stored as direct");
ok(rows.at(-1)[3] === "GOOGLEscript", "engine stripped to letters only");
r = await pvPost(new Request("https://q.example/api/pv", { method: "POST", body: "not json" }), env);
ok(r.status === 400, "bad json rejected");

/* 4) بشر ولا بوت */
ok(isBot(fakeReq("Mozilla/5.0 (Windows NT 10.0) Chrome/120", {}, {}), 0) === 0, "desktop Chrome counts as human");
ok(isBot(fakeReq("Mozilla/5.0 (iPhone) Safari/604.1", {}, {}), 0) === 0, "iPhone Safari counts as human");
ok(isBot(fakeReq("curl/8.4.0", {}, {}), 0) === 1, "curl counts as a bot");
ok(isBot(fakeReq("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", {}, {}), 0) === 1, "Googlebot UA counts as a bot");
ok(isBot(fakeReq("Mozilla/5.0 HeadlessChrome/120", {}, {}), 0) === 1, "HeadlessChrome counts as a bot");
ok(isBot(fakeReq("", {}, {}), 0) === 1, "no user-agent counts as a bot");
ok(isBot(fakeReq("Mozilla/5.0 Chrome/120", { verifiedBotCategory: "search_engine" }, {}), 0) === 1, "Cloudflare verified-bot category counts as a bot");
ok(isBot(fakeReq("Mozilla/5.0 Chrome/120", { botManagement: { verifiedBot: true } }, {}), 0) === 1, "Cloudflare botManagement.verifiedBot counts as a bot");
ok(isBot(fakeReq("Mozilla/5.0 Chrome/120", {}, {}), 1) === 1, "navigator.webdriver flag counts as a bot");
await pvPost(mk({ p: "/bot-path/", r: "direct" }, "7.7.7.7", "curl/8.4.0"), env);
ok(rows.at(-1)[5] === 1, "bot row stored with bot=1");
await pvPost(mk({ p: "/wd-path/", r: "direct", w: 1 }, "7.7.7.8", "Mozilla/5.0 Chrome/120"), env);
ok(rows.at(-1)[5] === 1, "webdriver hit stored with bot=1");
await pvPost(mk({ p: "/probe-x/", r: "direct" }, "7.7.7.9", "probe-ua-1"), env);
ok(rows.at(-1)[5] === 1, "our own probe UA counts as a bot, never as a human");

/* 5) صفوف قديمة بلا عمود bot تتحسب «مش معروف» مش بشر */
rows.push([new Date().toISOString(), "/legacy/", "direct", "", 1, -1]);

/* 5b) قاعدة قديمة بلا عمود bot: القراءة بترقّي نفسها بدل ما ترجّع أصفار */
hasBot = false;
const migrated = await (await pvStats(new Request("https://q.example/api/pv?days=7"), env)).json();
ok(migrated.rows_read === rows.length, "stats migrates an old table (no bot column) and still reads every row");
ok(migrated.humans.pageviews === 5, "after self-migration the human count is right (" + migrated.humans.pageviews + ")");

/* 6) القراءة: مفصولة بشر/بوت، مفيش رقم مدمج */
const j = await (await pvStats(new Request("https://q.example/api/pv?days=9999"), env)).json();
ok(j.ok === true, "stats returns ok");
ok(!("pageviews" in j) && !("sessions" in j), "no merged total in the response");
ok(j.humans.pageviews === 5 && j.humans.sessions === 3, "humans counted separately (" + j.humans.pageviews + " pv / " + j.humans.sessions + " sess)");
ok(j.bots.pageviews === 3 && j.bots.sessions === 3, "bots counted separately (" + j.bots.pageviews + " pv / " + j.bots.sessions + " sess)");
ok(j.unknown.pageviews === 1 && j.unknown.sessions === 1, "rows from before the bot column are unknown, not human");
ok(j.rows_read === rows.length, "every stored row was read (" + j.rows_read + ")");
ok(Array.isArray(j.by_day) && j.by_day.length === 1, "by_day groups days");
ok(j.by_day.some(d => d.human_pv === 5), "by_day carries the human split");
ok(j.by_day.some(d => d.bot_pv === 3), "by_day carries the bot split");
ok(Array.isArray(j.by_source) && j.by_source.some(x => x.ref === "search" && x.human_pv === 1), "by_source carries the human split");
ok(Array.isArray(j.by_path) && j.by_path.some(x => x.path === "/legacy/" && x.unknown_pv === 1), "by_path shows the unknown row as unknown");
ok(j.by_path.every(x => typeof x.first_ts === "string" && x.first_ts <= x.last_ts), "by_path carries first/last hit per path");
ok(j.by_path.some(x => x.path === "/bot-path/" && x.bot_pv === 1 && x.human_pv === 0), "a bot path never shows human pageviews");
ok(/no cookies/i.test(j.note) && /estimate/i.test(j.note), "note says sessions are an estimate and cookies are absent");
ok(/not counted as humans/i.test(j.note), "note says unknown rows are not humans");

/* 7) الحقن */
const html = fs.readFileSync("/tmp/qr/public/articles/sadaqah-guide-ar/index.html", "utf8");
const outHtml = injectBeacon(html);
ok(outHtml.includes("/api/pv"), "beacon injected into a real article page");
ok(outHtml.indexOf("</body>") > outHtml.indexOf("/api/pv"), "beacon sits before </body>");
ok(injectBeacon(outHtml) === outHtml, "second injection is a no-op");
ok(!injectBeacon("<p>x</p>").includes("undefined"), "page without </body> still valid");
ok(outHtml.includes("navigator.webdriver"), "beacon reports navigator.webdriver so automation is not counted as human");
ok(/try\{[\s\S]*sendBeacon[\s\S]*\}catch/.test(outHtml), "beacon is wrapped so a failure cannot break the page");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
