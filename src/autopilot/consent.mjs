/**
 * بوابات النشر: مين مسموح له يرفع، وبأي ظهور، وإزاي نوقف الكل فورًا.
 *
 * خمس قواعد حاكمة (كل واحدة ليها مسار في الكود، مش تعليق):
 *  ١) الرفع التلقائي **مقفول افتراضيًا** لكل حساب، ويتفتح بمفتاح صريح
 *     (`ap:autopilot:<uid>` = "1") مش بمجرد الربط.
 *  ٢) موافقة ربط OAuth مش موافقة نشر: لازم `setPublishConsent` بيتكتب فيه اسم
 *     القناة وعدد الفيديوهات في اليوم والظهور، وبيتخزن بتاريخه.
 *  ٣) مفتاح إيقاف واحد (`ap:killswitch`) بيوقف كل الرفع لكل الحسابات فورًا.
 *  ٤) أول ٣ رفعات لأي حساب تبقى private أو unlisted، والتحويل لـpublic قرار
 *     المستخدم بعد كده.
 *  ٥) كل رفعة بتتسجل بمعرّف الفيديو والوقت والظهور في سجل النشر.
 */

export const FIRST_UPLOADS_UNLISTED = 3;
export const VISIBILITIES = ["private", "unlisted", "public"];
export const MAX_PER_DAY = 3;
const LOG_KEEP = 200;

export const C = {
  killSwitch: "ap:killswitch",
  autopilot: (uid) => `ap:autopilot:${uid}`,
  consent: (uid) => `ap:pubconsent:${uid}`,
  log: (uid) => `ap:uploadlog:${uid}`,
};

async function getJson(kv, key, fallback) {
  const raw = await kv.get(key);
  if (!raw) return fallback;
  try {
    const v = JSON.parse(raw);
    return v == null ? fallback : v;
  } catch {
    return fallback;
  }
}

async function putJson(kv, key, value) {
  await kv.put(key, JSON.stringify(value));
  return value;
}

/* ---------- ٣) مفتاح الإيقاف ---------- */

export async function readKillSwitch(kv) {
  const v = await getJson(kv, C.killSwitch, null);
  return { on: !!(v && v.on), at: v?.at || null, by: v?.by || null };
}

export async function setKillSwitch(kv, on, { now = new Date(), by = "user" } = {}) {
  const state = { on: !!on, at: now.toISOString(), by };
  await putJson(kv, C.killSwitch, state);
  return state;
}

/* ---------- ١) مفتاح تشغيل لكل حساب ---------- */

export async function readAutopilotSwitch(kv, uid) {
  return (await kv.get(C.autopilot(uid))) === "1";
}

export async function setAutopilotSwitch(kv, uid, on, { now = new Date(), by = "user" } = {}) {
  if (on) {
    // التشغيل مايتمش من غير موافقة نشر مكتوبة
    const consent = await getPublishConsent(kv, uid);
    if (!consent) return { ok: false, reason: "consent_required" };
    await kv.put(C.autopilot(uid), "1");
    return { ok: true, on: true, at: now.toISOString(), by };
  }
  await kv.put(C.autopilot(uid), "0");
  return { ok: true, on: false, at: now.toISOString(), by };
}

/* ---------- ٢) موافقة النشر ---------- */

export async function getPublishConsent(kv, uid) {
  const v = await getJson(kv, C.consent(uid), null);
  if (!v || !v.channel_title || !VISIBILITIES.includes(v.visibility)) return null;
  return v;
}

export async function setPublishConsent(kv, uid, { channel_title, per_day, visibility, now = new Date() } = {}) {
  const title = String(channel_title || "").trim();
  if (!title) return { ok: false, reason: "channel_title_required" };
  if (!VISIBILITIES.includes(visibility)) return { ok: false, reason: "visibility_invalid" };
  const n = Number(per_day);
  if (!Number.isInteger(n) || n < 1 || n > MAX_PER_DAY) return { ok: false, reason: "per_day_invalid" };
  const record = {
    channel_title: title,
    per_day: n,
    visibility,
    at: now.toISOString(),
    text: `بنشر على قناة «${title}» ${n} فيديو في اليوم، بظهور ${visibility}، وأول ${FIRST_UPLOADS_UNLISTED} رفعات تبقى private أو unlisted مهما اختارت.`,
  };
  await putJson(kv, C.consent(uid), record);
  return { ok: true, consent: record };
}

/* ---------- ٤) الظهور الفعلي ---------- */

/** أول ٣ رفعات: private/unlisted بس. بعد كده: اللي المستخدم وافق عليه. */
export function visibilityFor(consent, uploadedCount) {
  const wanted = consent?.visibility || "private";
  if (Number(uploadedCount || 0) < FIRST_UPLOADS_UNLISTED && wanted === "public") return "unlisted";
  return wanted;
}

/** معرّف قصير للموافقة: بيتسجل مع كل رفعة عشان نعرف الرفعة كانت تحت أنهي نص. */
export async function consentId(consent) {
  if (!consent) return null;
  const basis = `${consent.channel_title}|${consent.per_day}|${consent.visibility}|${consent.at}`;
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(basis));
  return [...new Uint8Array(buf)].slice(0, 6).map(b => b.toString(16).padStart(2, "0")).join("");
}

/* ---------- ٥) سجل النشر ---------- */

export async function logUpload(kv, uid, entry, { now = new Date() } = {}) {
  const list = await getJson(kv, C.log(uid), []);
  const rows = Array.isArray(list) ? list : [];
  const row = {
    skipped: !!entry.skipped,
    reason: entry.reason || null,
    consent_id: entry.consent_id || null,
    video_id: entry.video_id || null,
    url: entry.url || null,
    at: (entry.at || now).toString ? entry.at || now.toISOString() : now.toISOString(),
    visibility: entry.visibility || null,
    slot: entry.slot || null,
    title: entry.title || null,
  };
  const next = [row, ...rows].slice(0, LOG_KEEP);
  await putJson(kv, C.log(uid), next);
  return row;
}

export async function readUploadLog(kv, uid) {
  const list = await getJson(kv, C.log(uid), []);
  return Array.isArray(list) ? list : [];
}

export async function uploadedCount(kv, uid) {
  return (await readUploadLog(kv, uid)).length;
}

/* ---------- البوابة الواحدة اللي الكرون بيسألها ---------- */

/**
 * هل مسموح رفع تلقائي لهذا الحساب الآن؟
 * بيرجع {ok:true} أو {ok:false, reason} — والسبب بيتسجل، مش بيتبلع.
 */
export async function autoUploadGate(kv, uid, { enabled = false } = {}) {
  const kill = await readKillSwitch(kv);
  if (kill.on) return { ok: false, reason: "kill_switch" };
  if (!enabled) return { ok: false, reason: "autopilot_off" };
  if (!(await readAutopilotSwitch(kv, uid))) return { ok: false, reason: "autopilot_off" };
  const consent = await getPublishConsent(kv, uid);
  if (!consent) return { ok: false, reason: "consent_required" };
  return { ok: true, consent };
}
