#!/usr/bin/env node
/* اختبار سياسة /proxy: مين مسموح، وأنهي أنواع وأحجام. بيفشل لو رجع أي سلوك بروكسي مفتوح. */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
(async () => {
  const P = await import(path.join(ROOT, "src", "proxy_policy.mjs"));
  const items = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, "public", "proxy-items.json"), "utf8")));
  const U = (s) => new URL(s);
  let pass = 0, fail = 0;
  const chk = (name, cond, extra) => { if (cond) { pass++; console.log("OK   " + name); } else { fail++; console.log("FAIL " + name + (extra ? " — " + extra : "")); } };

  const one = [...items][0];
  chk(`الكتالوج مسموح (${items.size} item · مثال ${one})`,
    P.okTarget(U(`https://archive.org/download/${one}/murattal/128/001.m4a`), items));
  chk("عقدة التحويل dn*.archive.org مسموحة لنفس الـitem",
    P.okTarget(U(`https://dn711000.ca.archive.org/0/items/${one}/murattal/128/001.m4a`), items));
  chk("item تاني على أرشيف الإنترنت مرفوض",
    !P.okTarget(U("https://archive.org/download/nasa_image_gallery_20120315/x.torrent"), items));
  chk("wildcard على .archive.org مرفوض",
    !P.okTarget(U("https://ia801504.us.archive.org/0/items/other-item/x.mp3"), items));
  chk("jsdelivr jquery مرفوض",
    !P.okTarget(U("https://cdn.jsdelivr.net/npm/jquery@3.7.1/dist/jquery.min.js"), items));
  chk("jsdelivr كتاب الحديث مسموح",
    P.okTarget(U("https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-bukhari.min.json"), items));
  chk("overpass مسموح", P.okTarget(U("https://overpass-api.de/api/interpreter?data=x"), items));
  chk("نطاق غريب مرفوض", !P.okTarget(U("https://example.com/x.exe"), items));
  chk("raw.githubusercontent مرفوض", !P.okTarget(U("https://raw.githubusercontent.com/a/b/main/c.json"), items));
  chk("بروتوكول غير http مرفوض", !P.okTarget(U("ftp://archive.org/download/x/1.mp3"), items));

  chk("audio/mpeg مسموح", P.typeAllowed("audio/mpeg"));
  /* /proxy بقى صوت بس: أي نوع تاني بيترفض 415 قبل أي بايت. */
  chk("application/json مرفوض", !P.typeAllowed("application/json"));
  chk("application/zip مرفوض", !P.typeAllowed("application/zip"));
  chk("application/x-msdownload مرفوض", !P.typeAllowed("application/x-msdownload"));
  chk("octet-stream على مسار mp3 مسموح", P.typeAllowed("application/octet-stream", "/download/x/001.mp3"));
  chk("octet-stream على مسار غير صوت مرفوض", !P.typeAllowed("application/octet-stream", "/download/x/001.zip"));
  chk(".. في المسار مرفوض", !P.okTarget(U(`https://archive.org/download/${one}/../001.mp3`), items));
  chk("ترميز % في المسار مرفوض", !P.okTarget(U(`https://archive.org/download/${one}/%2e%2e/001.mp3`), items));
  chk("امتداد غير صوتي على نفس الـitem مرفوض", !P.okTarget(U(`https://archive.org/download/${one}/x.zip`), items));
  chk("سقف الصوت 400MB", P.maxBytesFor("audio/mp4") === 400 * 1024 * 1024);
  chk("سقف غير الصوت 5MB", P.maxBytesFor("application/json") === 5 * 1024 * 1024);
  chk("الصوت inline باسم الملف", P.dispositionFor("audio/mpeg", "/download/x/001.m4a") === 'inline; filename="001.m4a"');
  chk("غير الصوت بلا disposition", P.dispositionFor("application/json", "/api/interpreter") === "");
  chk("حد المعدل 30/دقيقة", P.PROXY_PER_MIN === 30);

  console.log(fail ? `\n${fail} FAILED, ${pass} ok` : `\nALL OK (${pass} checks)`);
  process.exit(fail ? 1 : 0);
})();
