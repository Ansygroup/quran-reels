/* اختبار العدّاد: بيتشغّل في Node بلا Cloudflare، بـD1 مزيّف في الذاكرة. */
import { pvPost, pvStats, injectBeacon } from "/tmp/qr/src/pv.mjs";
import fs from "node:fs";

let rows = [];
let failFirst = true; /* أول كتابة تفشل عشان نتأكد إن CREATE TABLE بيتنفّذ بعدها */
const DB = {
  prepare(sql) {
    const stmt = {
      async run() {
        if (/^CREATE TABLE/i.test(sql)) { failFirst = false; return { success: true }; }
        throw new Error("run() called without bind on: " + sql);
      },
      bind(...args) {
        return {
          async run() {
            if (/^CREATE TABLE/i.test(sql)) { failFirst = false; return { success: true }; }
            if (/^INSERT/i.test(sql)) {
              if (failFirst) throw new Error("no such table: pv");
              rows.push(args); return { success: true };
            }
            throw new Error("unexpected sql " + sql);
          },
          async all() {
            const since = args[0];
            if (/COUNT\(\*\) AS total/i.test(sql)) return { results: [{ total: rows.filter(r => r[0].slice(0, 10) >= since).length }] };
            const m = new Map();
            for (const r of rows) {
              if (r[0].slice(0, 10) < since) continue;
              const k = r[0].slice(0, 10) + "|" + r[2];
              m.set(k, (m.get(k) || 0) + 1);
            }
            return { results: [...m.entries()].map(([k, n]) => { const [day, ref] = k.split("|"); return { day, ref, n }; }) };
          },
        };
      },
    };
    return stmt;
  },
};

const env = { DB };
const mk = (body, ip = "1.2.3.4") => new Request("https://q.example/api/pv", {
  method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip }, body: JSON.stringify(body),
});

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log("  ok  ", name); } else { fail++; console.log("  FAIL", name); } };

/* 1) أول كتابة بتفشل (مفيش جدول) وبعدها لازم تنجح */
let r = await pvPost(mk({ p: "/articles/x/", r: "search", e: "google" }), env);
ok(r.status === 204, "first insert survives a missing table (creates it, then writes)");
ok(rows.length === 1, "row actually stored");
ok(rows[0][1] === "/articles/x/" && rows[0][2] === "search" && rows[0][3] === "google", "path/ref/engine stored as sent");

/* 2) قيم غلط بتتصحّح أو تترفض */
r = await pvPost(mk({ p: "no-slash", r: "search" }), env);
ok(r.status === 400, "path not starting with / is rejected");
r = await pvPost(mk({ p: "/x/", r: "hacker", e: "GOOGLE<script>" }), env);
ok(r.status === 204 && rows.at(-1)[2] === "direct", "unknown ref falls back to direct");
ok(rows.at(-1)[3] === "GOOGLEscript", "engine is sanitised to [a-z0-9.-]");

/* 3) جسم كبير وJSON غلط */
r = await pvPost(mk({ p: "/" + "a".repeat(600) }), env);
ok(r.status === 413, "oversized body rejected");
r = await pvPost(new Request("https://q.example/api/pv", { method: "POST", headers: { "cf-connecting-ip": "9.9.9.9" }, body: "not json" }), env);
ok(r.status === 400, "bad json rejected");

/* 4) rate limit */
let limited = 0;
for (let i = 0; i < 130; i++) { const rr = await pvPost(mk({ p: "/rl/" }, "5.5.5.5"), env); if (rr.status === 429) limited++; }
ok(limited > 0, "per-IP rate limit kicks in (" + limited + " of 130 blocked)");

/* 5) القراءة بترجّع الإجمالي */
const st = await pvStats(new Request("https://q.example/api/pv?days=7"), env);
const j = await st.json();
ok(j.ok === true && j.total_pageviews >= 3, "stats total counts stored rows (" + j.total_pageviews + ")");
ok(Array.isArray(j.rows) && j.rows.length >= 1, "stats returns day/ref rows");
ok(/no cookies/i.test(j.note), "stats carries the privacy note");

/* 6) الحقن في HTML حقيقي */
const html = fs.readFileSync("/tmp/qr/public/articles/sadaqah-guide-ar/index.html", "utf8");
const outHtml = injectBeacon(html);
ok(outHtml.includes("/api/pv"), "beacon injected into a real article page");
ok(outHtml.indexOf("</body>") > outHtml.indexOf("/api/pv"), "beacon sits before </body>");
ok(injectBeacon(outHtml) === outHtml, "second injection is a no-op (no double counting)");
ok(!injectBeacon("<p>no body tag</p>").includes("undefined"), "page without </body> still gets valid html");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
