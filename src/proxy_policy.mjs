/* سياسة /proxy: مين مسموح، وأنهي أنواع، وأنهي أحجام، وإزاي الرد بيتقدّم.
   منفصلة عن الوركر عشان تتختبر في Node من غير Cloudflare. */

/* نطاقات JSON اللي الموقع بيحتاجها فعلًا (بحث المساجد). مفيش نطاق عام هنا. */
export const API_HOSTS = new Set([
  "overpass-api.de", "overpass.osm.ch", "overpass.kumi.systems", "lz4.overpass-api.de",
]);

/* مسار jsdelivr الوحيد المسموح: كتاب الحديث اللي tools-b بيجيبه. */
const JSDELIVR_RE = /^\/gh\/fawazahmed0\/hadith-api@[0-9.]+\/editions\/ara-[a-z-]+\.min\.json$/;

const ITEM_RE = /\/(?:download|items)\/(dhikr-alhuda-[a-z0-9-]+)\//;

export const itemOf = (pathname) => {
  const m = ITEM_RE.exec(pathname || "");
  return m ? m[1] : "";
};

/* مسموح: (١) ملفات من كتالوجنا المسجّل بالاسم في public/proxy-items.json، على
   archive.org أو على عُقد التحويل dn… و ia… التابعة له — بمطابقة اسم الـitem نفسه،
   مش wildcard على أرشيف الإنترنت؛ (٢) overpass لبحث المساجد؛ (٣) كتاب الحديث على
   jsdelivr بمساره بالظبط. أي حاجة تانية مرفوضة. */
/* امتدادات الصوت المسموح بها في /proxy. مفيش ملف تاني بيتقدّم من المسار ده:
   المسار ده بيجيب بايتات صوت للرندر، وأي حاجة تانية بتترفض قبل أي بايت. */
const AUDIO_EXT_RE = /\.(mp3|ogg|m4a|opus)$/i;
export const isAudioPath = (p) => AUDIO_EXT_RE.test(p || "");

/* مسار مش نظيف = رفض: .. أو ترميز أو باك سلاش. روابط الأرشيف أسماء عادية،
   فمفيش سبب مشروع لأي ترميز هنا. */
export const dirtyPath = (p) => /(^|\/)\.\.(\/|$)|%|\\|\u0000/.test(p || "");

export function okTarget(u, items) {
  if (!u || (u.protocol !== "http:" && u.protocol !== "https:")) return false;
  const h = u.hostname.toLowerCase(), p = u.pathname || "";
  if (dirtyPath(p)) return false;
  const it = itemOf(p);
  if (it) {
    if (!items || !items.has(it)) return false;
    if (!isAudioPath(p)) return false;
    if (/^(www\.)?archive\.org$/.test(h)) return p.startsWith("/download/" + it + "/");
    if (h.endsWith(".archive.org")) return p.includes("/items/" + it + "/") || p.includes("/download/" + it + "/");
    return false;
  }
  if (API_HOSTS.has(h)) return p === "/api/interpreter";
  if (h === "cdn.jsdelivr.net") return JSDELIVR_RE.test(p);
  return false;
}

const AUDIO_RE = /^audio\//i;
const OTHER_RE = /^(application\/json|text\/plain|text\/xml|application\/ld\+json)\b/i;
export const isAudio = (t) => AUDIO_RE.test(t || "");
/* الصوت بس. application/octet-stream مقبول فقط لو المسار نفسه امتداد صوت،
   لأن بعض عُقد archive.org بترجّع النوع العام للملف الصوتي. */
export const typeAllowed = (t, pathname) =>
  AUDIO_RE.test(t || "") ||
  (isAudioPath(pathname) && /^(application\/octet-stream|binary\/octet-stream|application\/ogg)\b/i.test(t || "")) ||
  (OTHER_RE.test(t || "") && isAudioPath(pathname));

export const PROXY_PER_MIN = 30;
export const AUDIO_MAX = 400 * 1024 * 1024;
export const OTHER_MAX = 5 * 1024 * 1024;
export const maxBytesFor = (type) => (isAudio(type) ? AUDIO_MAX : OTHER_MAX);

/* الصوت بس هو اللي بيتقدّم inline (المتصفح يشغّله)؛ أي ملف تاني مرفوض أصلًا
   بالأنواع المسموحة، فمفيش حاجة تتقدّم attachment من غير اسم واضح. */
export function dispositionFor(type, pathname) {
  if (!isAudio(type)) return "";
  const base = ((pathname || "").split("/").pop() || "audio.m4a").replace(/[^A-Za-z0-9._-]/g, "");
  return 'inline; filename="' + (base || "audio.m4a") + '"';
}
