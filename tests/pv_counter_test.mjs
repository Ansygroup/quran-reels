/* اختبار العدّاد (صفحات + جلسات) في Node بلا Cloudflare، بـD1 مزيّف في الذاكرة. */
import { pvPost, pvStats, injectBeacon } from "/tmp/qr/src/pv.mjs";
import fs from "node:fs";

let rows = [];            /* [ts, path, ref, eng, s] */
let tableExists = false;
const DB = {
  prepare(sql) {
    const stmt = {
      async run() {
        if (/^CREATE TABLE/i.test(sql)) { tableExists = true; return { success: true }; }
        if (/^ALTER TABLE/i.test(sql)) return { success: true };
        throw new Error("run() without bind: " + sql);
      },
      bind(...args) {
        return {
          async run() {
            if (/^INSERT/i.test(sql)) {
              if (!tableExists) throw new Error("no such table: pv");
              rows.push(args);
              return { success: true };
            }
            throw new Error("unexpected sql " + sql);
          },
          async all() {
            const since = args[0];
            const live = rows.filter(r => r[0].slice(0, 10) >= since);
            if (/SUM\(s\)/i.test(sql) && /COUNT\(\*\) AS pv/i.test(sql) && !/GROUP BY day/i.test(sql) && !/GROUP BY ref/i.test(sql) && !/GROUP BY path/i.test(sql))
              return { results: [{ pv: live.length, sess: live.reduce((a, r) => a + (r[4] || 0), 0) }] };
            if (/GROUP BY day/i.test(sql)) {
              const m = new Map();
              for (const r of live) {
                const d = r[0].slice(0, 10);
                const e = m.get(d) || { day: d, pv: 0, sess: 0 };
                e.pv++; e.sess += r[4] || 0; m.set(d, e);
              }
              return { results: [...m.values()] };
            }
            if (/GROUP BY path/i.test(sql)) {
              const m = new Map();
              for (const r of live) {
                const e = m.get(r[1]) || { path: r[1], pv: 0, sess: 0, first_ts: r[0], last_ts: r[0] };
                e.pv++; e.sess += r[4] || 0;
                if (r[0] < e.first_ts) e.first_ts = r[0];
                if (r[0] > e.last_ts) e.last_ts = r[0];
                m.set(r[1], e);
              }
              return { results: [...m.values()] };
            }
            if (/GROUP BY ref/i.test(sql)) {
              const m = new Map();
              for (const r of live) {
                const e = m.get(r[2]) || { ref: r[2], pv: 0, sess: 0 };
                e.pv++; e.sess += r[4] || 0; m.set(r[2], e);
              }
              return { results: [...m.values()] };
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

let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("  ok  ", n); } else { fail++; console.log("  FAIL", n); } };

/* 1) أول كتابة بتفشل (مفيش جدول) وبعدها لازم تنجح */
let r = await pvPost(mk({ p: "/articles/x/", r: "search", e: "google" }), env);
ok(r.status === 204, "first insert creates the table then writes");
ok(rows.length === 1, "row stored");
ok(rows[0][1] === "/articles/x/" && rows[0][2] === "search" && rows[0][3] === "google", "path/ref/engine stored as sent");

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
ok(r.status === 204 && rows.at(-1)[2] === "direct", "unknown ref falls back to direct");
ok(rows.at(-1)[3] === "GOOGLEscript", "engine sanitised");
r = await pvPost(mk({ p: "/" + "a".repeat(600) }), env);
ok(r.status === 413, "oversized body rejected");
r = await pvPost(new Request("https://q.example/api/pv", { method: "POST", headers: { "cf-connecting-ip": "8.8.8.8" }, body: "not json" }), env);
ok(r.status === 400, "bad json rejected");

/* 4) rate limit */
let limited = 0;
for (let i = 0; i < 130; i++) { const rr = await pvPost(mk({ p: "/rl/" }, "5.5.5.5"), env); if (rr.status === 429) limited++; }
ok(limited > 0, "per-IP rate limit fires (" + limited + "/130 blocked)");

/* 5) القراءة */
const j = await (await pvStats(new Request("https://q.example/api/pv?days=7"), env)).json();
ok(j.ok === true && j.pageviews >= 5, "stats counts pageviews (" + j.pageviews + ")");
ok(j.sessions >= 2 && j.sessions < j.pageviews, "sessions counted and smaller than pageviews (" + j.sessions + ")");
ok(Array.isArray(j.by_day) && j.by_day.length === 1, "by_day groups today");
ok(j.by_day[0].sess >= 2, "by_day carries sessions");
ok(Array.isArray(j.by_source) && j.by_source.some(x => x.ref === "search"), "by_source carries search");
ok(/no cookies/i.test(j.note) && /estimate/i.test(j.note), "note says sessions are an estimate and cookies are absent");
ok(Array.isArray(j.by_path) && j.by_path.length > 1, "by_path splits rows by page path (" + (j.by_path || []).length + " paths)");
ok((j.by_path || []).some(x => x.path === "/rl/"), "by_path carries the /rl/ path");
ok((j.by_path || []).reduce((a, x) => a + x.pv, 0) === j.pageviews, "by_path pageviews add up to the total");
ok((j.by_path || []).every(x => typeof x.sess === "number"), "by_path carries sessions per path");
ok((j.by_path || []).every(x => typeof x.first_ts === "string" && x.first_ts <= x.last_ts), "by_path carries a first and last timestamp per path");

/* 6) الحقن */
const html = fs.readFileSync("/tmp/qr/public/articles/sadaqah-guide-ar/index.html", "utf8");
const outHtml = injectBeacon(html);
ok(outHtml.includes("/api/pv"), "beacon injected into a real article page");
ok(outHtml.indexOf("</body>") > outHtml.indexOf("/api/pv"), "beacon sits before </body>");
ok(injectBeacon(outHtml) === outHtml, "second injection is a no-op");
ok(!injectBeacon("<p>x</p>").includes("undefined"), "page without </body> still valid");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
