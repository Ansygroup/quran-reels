/* الجسر بين صفحة /account والمولّد اللي بيشتغل على GitHub Actions.
 *
 * المولّد (scripts/gha_autopilot.js على فرع cloudflare-deploy) بياخد شغله من
 * /api/cron/due وبيقرا سجل واحد: ap:<uid> فيه enabled + template. الصفحة كانت
 * بتكتب ap:set:<uid> بس، فكل اللي المستخدم بيعمله كان بيوصل للمكتبة ومش بيوصل
 * للمولّد. الملف ده بيخلي السجل القديم هو اللي بيتكتب، واللي بيتقري في الواجهة.
 *
 * السجل ده كمان هو دفتر السلوتات: المولّد بيسجّل فيه اللي اتنشر، والوركر بيقراه
 * قبل ما ينشر من المكتبة، عشان مفيش فيديو يتنشر مرتين في نفس السلوت.
 */
import { getJson, putJson } from "./store.mjs";

export const legacyKey = (uid) => `ap:${uid}`;
/* القارئ مش اختيار المستخدم: فرع cloudflare-deploy فيه RECITERS_PUBLIC_ONLY = true
 * وPUBLIC_RECITERS = [عاقب عزيز] لأن ده الوحيد الموثّق حقوقه للنشر التلقائي.
 * أي قارئ تاني في السجل بيتم تجاهله هناك، فبنعرضه للقراءة بس بدل ما نوعد بحاجة مش بتتنفّذ. */
export const FIXED_RECITER = { id: "aaqib-azeez-murattal", name: "عاقب عزيز" };
export const CONTENT_MODES = [
  { id: "mix", name: "منوّع" },
  { id: "famous", name: "سور مشهورة" },
  { id: "sequential", name: "بالترتيب" },
];
export const PRIVACY = [
  { id: "private", name: "خاص (توصية)" },
  { id: "unlisted", name: "غير مُدرج" },
  { id: "public", name: "عام" },
];
const RECITER_IDS = new Set([FIXED_RECITER.id]);
const MODE_IDS = new Set(CONTENT_MODES.map((m) => m.id));
const PRIVACY_IDS = new Set(PRIVACY.map((p) => p.id));

/** القالب الافتراضي: المولّد بيرفض قالب فاضي، فلازم يبقى فيه محتوى من أول لحظة. */
export function defaultTemplate() {
  return { content_mode: "mix", reciter_mode: "rotate", reciter: "", background: "rotate", privacy: "private" };
}

export function normalizeTemplate(t) {
  const src = t && typeof t === "object" ? t : {};
  const reciter = RECITER_IDS.has(String(src.reciter || "")) ? String(src.reciter || "") : "";
  return {
    ...src,
    content_mode: MODE_IDS.has(src.content_mode) ? src.content_mode : "mix",
    reciter_mode: reciter ? "fixed" : "rotate",
    reciter,
    background: typeof src.background === "string" && src.background ? src.background : "rotate",
    privacy: PRIVACY_IDS.has(src.privacy) ? src.privacy : "private",
  };
}

export function slotHours(perDay, startHour) {
  const n = Number(perDay) === 2 ? 2 : 3;
  const step = 24 / n;
  const start = Number.isInteger(Number(startHour)) ? ((Number(startHour) % 24) + 24) % 24 : 8;
  return Array.from({ length: n }, (_, k) => ((start + k * step) % 24 + 24) % 24);
}

export function normalizeLegacy(raw, uid) {
  const rec = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
  const perDay = Number(rec.per_day) === 2 ? 2 : 3;
  const startHour = Number.isInteger(Number(rec.start_hour)) ? ((Number(rec.start_hour) % 24) + 24) % 24 : 8;
  return {
    ...rec,
    uid: rec.uid || uid,
    enabled: rec.enabled === true,
    per_day: perDay,
    start_hour: startHour,
    tz: typeof rec.tz === "string" && rec.tz ? rec.tz : "Africa/Cairo",
    template: normalizeTemplate(rec.template),
    slots: rec.slots && typeof rec.slots === "object" ? rec.slots : { day: "", hours: [] },
    pending: Array.isArray(rec.pending) ? rec.pending : [],
  };
}

export async function readLegacy(kv, uid) {
  const raw = await getJson(kv, legacyKey(uid), null);
  return raw ? normalizeLegacy(raw, uid) : null;
}

export async function writeLegacy(kv, uid, patch) {
  const cur = await readLegacy(kv, uid);
  const next = normalizeLegacy({ ...(cur || { enabled: false }), ...patch }, uid);
  await putJson(kv, legacyKey(uid), next);
  return next;
}

const cairoHM = (d) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
export const cairoDay = (d) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** ساعات النهاردة اللي وقتها جه ولسه ما اتنشرتش، بفترة سماح = المسافة بين السلوتات. */
export function dueHours(rec, now = new Date()) {
  const hours = slotHours(rec.per_day, rec.start_hour);
  /* سلوت بيتلحق لمدة ٣ ساعات بس: بعده يعتبر فايت، ومش بنعمل رندر متأخر وسط سلوت تاني. */
  const grace = Math.min(180, Math.round((24 / hours.length) * 60) - 30);
  const [h, m] = cairoHM(now).split(":").map(Number);
  const nowMin = h * 60 + m;
  const day = cairoDay(now);
  const done = rec.slots && rec.slots.day === day && Array.isArray(rec.slots.hours) ? rec.slots.hours.map(Number) : [];
  const claimed = new Set((rec.pending || []).filter((p) => (p.claim_until || 0) > now.getTime()).map((p) => Number(p.hour)));
  return hours.filter((hour) => {
    if (done.includes(hour) || claimed.has(hour)) return false;
    const start = Math.round(hour * 60);
    return nowMin >= start && nowMin < start + grace;
  });
}

export function markSlotDone(rec, hour, day = rec.slots?.day || "") {
  const today = day || cairoDay(new Date());
  const hours = rec.slots && rec.slots.day === today && Array.isArray(rec.slots.hours) ? rec.slots.hours.slice() : [];
  if (!hours.includes(hour)) hours.push(hour);
  return { ...rec, slots: { day: today, hours } };
}

/** آخر سلوت اتنشر من المكتبة — الوركر بيسجّله عشان المولّد ميعملش واحد تاني في نفس الوقت. */
export async function legacySlotState(kv, uid, day) {
  const slots = await getJson(kv, `ap:slots:${uid}:${day}`, {});
  return slots && typeof slots === "object" ? slots : {};
}
