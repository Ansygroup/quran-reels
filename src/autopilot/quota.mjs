/**
 * عدّاد حصة الرفع على يوتيوب — **إلزامي**: مفيش رفع بيعدّي من غيره.
 *
 * المصدر: https://developers.google.com/youtube/v3/docs/videos/insert
 * «A call to this method uses the dedicated Video Uploads quota bucket (1 unit per
 * call, with default limits of 100 uploads per day and 100 per minute per project).»
 *
 * الحصة **للمشروع** مش للقناة: كل القنوات على نفس مشروع جوجل بتتقاسم نفس الـ١٠٠.
 * عشان كده المفتاح فيه معرّف المشروع (`UPLOAD_PROJECT_ID`)، ولو مش متضبط بيبقى
 * "unset" — كل الحسابات بتتقاسم عدّاد واحد، وده الاحتياط الآمن.
 *
 * إعادة التعيين منتصف الليل بتوقيت المحيط الهادي، والهامش ٥ بيوقف العدّاد قبل
 * الحد الصلب. الرفع بيحجز قبل ما يبدأ وبيتحرّر لو ما وصلش ليوتيوب، فأسوأ حالة
 * إن العدّاد يزوّد (تأجيل) مش إنه يرفع أكتر من الحد.
 */

export const DAILY_UPLOAD_CAP = 100;
export const MINUTE_UPLOAD_CAP = 100;
export const SAFETY_MARGIN = 5;

/**
 * سقف التصميم: ١٠٠ رفعة/يوم ÷ ٣ فيديوهات للعميل = ٣٣ حساب لكل مشروع رفع.
 * العدد ده حاكم، مش تعليق: `set_enabled` بيرفض الحساب الـ٣٤ بنفس الرقم.
 */
export const MAX_ACCOUNTS_PER_PROJECT = 33;

/** معرّف مشروع الرفع من البيئة (binding مش سر). */
export function projectOf(env) {
  const p = env && (env.UPLOAD_PROJECT_ID || env.GOOGLE_PROJECT_ID);
  return p ? String(p) : "unset";
}

export function quotaDayKey(now) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

/** دقيقة UTC — كافية لحد الـ١٠٠/دقيقة (مش محتاجة توقيت المحيط الهادي). */
export function quotaMinuteKey(now) {
  return now.toISOString().slice(0, 16);
}

function dayKey(projectId, now) { return `ap:quota:${projectId}:${quotaDayKey(now)}`; }
function minuteKey(projectId, now) { return `ap:qmin:${projectId}:${quotaMinuteKey(now)}`; }

async function readNum(kv, k) {
  const n = Number(await kv.get(k));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export async function readUsage(kv, now, { projectId = "unset" } = {}) {
  return readNum(kv, dayKey(projectId, now));
}

export async function readMinuteUsage(kv, now, { projectId = "unset" } = {}) {
  return readNum(kv, minuteKey(projectId, now));
}

export async function reserveUpload(kv, now, { projectId = "unset", cap = DAILY_UPLOAD_CAP, minuteCap = MINUTE_UPLOAD_CAP } = {}) {
  const ceiling = Math.max(0, cap - SAFETY_MARGIN);
  const used = await readNum(kv, dayKey(projectId, now));
  if (used >= ceiling) return { ok: false, reason: "day", used, cap, ceiling, project: projectId };

  const minuteUsed = await readNum(kv, minuteKey(projectId, now));
  if (minuteUsed >= minuteCap) return { ok: false, reason: "minute", minuteUsed, minuteCap, project: projectId };

  await kv.put(dayKey(projectId, now), String(used + 1), { expirationTtl: 60 * 60 * 48 });
  await kv.put(minuteKey(projectId, now), String(minuteUsed + 1), { expirationTtl: 120 });
  return { ok: true, used: used + 1, cap, ceiling, minute_used: minuteUsed + 1, project: projectId };
}

export async function releaseUpload(kv, now, { projectId = "unset" } = {}) {
  const used = await readNum(kv, dayKey(projectId, now));
  if (used > 0) await kv.put(dayKey(projectId, now), String(used - 1), { expirationTtl: 60 * 60 * 48 });
  const minuteUsed = await readNum(kv, minuteKey(projectId, now));
  if (minuteUsed > 0) await kv.put(minuteKey(projectId, now), String(minuteUsed - 1), { expirationTtl: 120 });
  return Math.max(0, used - 1);
}
