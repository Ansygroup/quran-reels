#!/usr/bin/env node
/* build_publish_pack.js — «حزمة جاهزة للنشر»: أول ٦ فيديوهات بالظبط زي ما المولّد
 * هيعملهم (نفس chooseRecipe ونفس metadata اللي scripts/gha_autopilot.js بينده عليها)،
 * عشان أول ما القناة تتربط يبقى العنوان والوصف والوسوم جاهزين مش بنكتبهم وقتها.
 *
 * التشغيل: node scripts/build_publish_pack.js
 * المخرجات: content/publish-pack.json + content/publish-pack.md
 */
"use strict";
const fs = require("fs");
const path = require("path");
const auto = require("../lib/autopilot");
const { slotIndex } = require("./gha_autopilot.js");

const SITE = "https://quranreels.chatora.us.ci";
const TZ = "Africa/Cairo";
const PER_DAY = 3;
const START_HOUR = 8;
const SLOTS_WANTED = 6;
const FROM = process.env.PACK_FROM || new Date().toISOString();

const tpl = auto.parseTemplate({ content_mode: "mix", reciter_mode: "rotate", background: "rotate" });
const reciter = auto.PUBLIC_RECITERS[0];

/* نفس slotHours بتاعة السيرفر، مرتبة تصاعديًا: سلوت 00:00 بتاع اليوم بيجي قبل 08:00 بتاعه. */
function hoursOfDay() { const step = 24 / PER_DAY; return Array.from({ length: PER_DAY }, (_, k) => (START_HOUR + k * step) % 24).sort((a, b) => a - b); }
const label = (iso) => new Intl.DateTimeFormat("ar-EG", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

const now = new Date(FROM);
const day0 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
const items = [];
for (let d = 0; items.length < SLOTS_WANTED && d < 14; d++) {
  const day = new Date(day0.getTime() + d * 86400000);
  const dayKey = day.toISOString().slice(0, 10);
  for (const h of hoursOfDay()) {
    if (items.length >= SLOTS_WANTED) break;
    const at = new Date(`${dayKey}T${String(h).padStart(2, "0")}:00:00+02:00`);
    if (at.getTime() <= now.getTime()) continue;
    const slot = `${dayKey}T${String(h).padStart(2, "0")}`;
    const recipe = auto.chooseRecipe(tpl, slotIndex({ slot }, dayKey));
    const meta = auto.__test.metadata(recipe, reciter, "youtube");
    items.push({
      n: items.length + 1,
      slot,
      at: at.toISOString(),
      local: label(at.toISOString()),
      file: recipe.file,
      surah: Number(recipe.s),
      surah_name: String(meta.title).split("|")[0].trim(),
      ayahs: `${recipe.from}-${recipe.to}`,
      reciter: reciter.name,
      style: recipe.style || "card",
      title: meta.title,
      description: [meta.caption, meta.hashtags, SITE].filter(Boolean).join("\n\n"),
      tags: String(meta.hashtags || "").replace(/#/g, "").split(/[,\s]+/).filter(Boolean),
    });
  }
}

fs.writeFileSync(path.join(__dirname, "..", "content", "publish-pack.json"), JSON.stringify(items, null, 2) + "\n");
const md = [
  "# حزمة النشر — أول ٦ فيديوهات",
  "",
  `> مولّدة من نفس دوال المولّد (\`chooseRecipe\` + \`metadata\`) على جدول ${PER_DAY} فيديوهات/يوم بداية ${START_HOUR}:00 بتوقيت القاهرة.`,
  `> القارئ: ${reciter.name} (الوحيد الموثّق حقوقه للنشر التلقائي). الخصوصية وقت النشر: «خاص» لحد ما تتغيّر من الصفحة.`,
  "",
  "| # | الموعد | السورة | الآيات | العنوان |",
  "|---|--------|--------|--------|---------|",
  ...items.map((i) => `| ${i.n} | ${i.local} | ${i.surah_name} | ${i.ayahs} | ${i.title} |`),
  "",
  ...items.flatMap((i) => [
    `## ${i.n}. ${i.surah_name} — الآيات ${i.ayahs}`,
    "",
    `- **الموعد:** ${i.local} (${i.slot})`,
    `- **الملف:** \`${i.file}\` · **الأسلوب:** ${i.style} · **القارئ:** ${i.reciter}`,
    `- **العنوان:** ${i.title}`,
    "- **الوصف:**",
    "",
    "```",
    i.description,
    "```",
    "",
    `- **الوسوم:** ${i.tags.join(" · ")}`,
    "",
  ]),
].join("\n");
fs.writeFileSync(path.join(__dirname, "..", "content", "publish-pack.md"), md + "\n");
console.log(`publish-pack: ${items.length} slots · ${items[0].local} → ${items[items.length - 1].local}`);
console.log(items.map((i) => `  ${i.n} ${i.slot} ${i.surah_name} ${i.ayahs} · ${i.file}`).join("\n"));
