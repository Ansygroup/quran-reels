/**
 * طبقة تخزين الفيديوهات (blobs).
 *
 * التنفيذ الافتراضي: Workers KV — مجاني بالكامل، بلا كارت ولا التزام شهري.
 * التنفيذ البديل: R2 لو رجع يوم من الأيام (نفس الواجهة).
 *
 * حدود KV المهمة (مصدرها مستندات كلاودفلير، متحقَّق منها):
 *   - القيمة الواحدة: 25 MiB كحد أقصى.
 *   - المساحة الكلية على الخطة المجانية: 1 GB.
 *   - القراءة بعد الكتابة: eventual (مش فورية على مستوى الشبكة).
 * https://developers.cloudflare.com/kv/platform/limits/
 * https://developers.cloudflare.com/kv/platform/pricing/
 *
 * الحارس عندنا 24 MiB مش 25، عشان يفضل هامش قبل الحد الصلب.
 */

export const KV_VALUE_LIMIT = 25 * 1024 * 1024;
export const BLOB_MAX_BYTES = 24 * 1024 * 1024;

/** كل مفاتيح الفيديوهات في الـnamespace بنفس البادئة، منفصلة عن مفاتيح البيانات. */
export const BLOB_PREFIX = "vid:";
/** أقفال السلوتات. */
export const LOCK_PREFIX = "lock:";

/** "٢٣٫٤ ميجا" بدل "23.4 MB". */
export function sizeLabel(bytes, { roundUp = false } = {}) {
  const n = Number(bytes) || 0;
  const ar = new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 1 });
  if (n >= 1024 * 1024) {
    const mb = n / (1024 * 1024);
    // تقريب لفوق عشان الملف اللي أكبر من الحد مايظهرش "٢٤ ميجا" زي الحد نفسه
    return `${ar.format(roundUp ? Math.ceil(mb * 10) / 10 : mb)} ميجا`;
  }
  if (n >= 1024) return `${ar.format(n / 1024)} كيلو`;
  return `${ar.format(n)} بايت`;
}

/** رسالة الرفض: بتقول الحجم والحد، قبل أي كتابة. */
export function oversizeMessage(bytes) {
  return `حجم الفيديو ${sizeLabel(bytes, { roundUp: true })} والحد الأقصى ${sizeLabel(BLOB_MAX_BYTES)} — قلّل الجودة أو المدة وحاول تاني.`;
}

function kvBackend(kv) {
  return {
    kind: "kv",
    async put(key, bytes) {
      const size = bytes && (bytes.byteLength ?? bytes.length ?? 0);
      if (size > BLOB_MAX_BYTES) {
        const err = new Error(oversizeMessage(size));
        err.kind = "too_large";
        throw err;
      }
      await kv.put(key, bytes);
      return { key, size };
    },
    async get(key) {
      const buf = await kv.get(key, "arrayBuffer");
      if (!buf) return null;
      return { arrayBuffer: async () => buf };
    },
    async delete(key) {
      await kv.delete(key);
    },
    /** كل المفاتيح تحت البادئة، مع تتبّع الصفحات (KV بيرجّع cursor). */
    async list(prefix) {
      const names = [];
      let cursor;
      for (let guard = 0; guard < 100; guard++) {
        const page = await kv.list({ prefix, cursor });
        for (const k of page.keys || []) names.push(k.name);
        if (page.list_complete || !page.cursor) break;
        cursor = page.cursor;
      }
      return names;
    },
  };
}

function r2Backend(bucket) {
  return {
    kind: "r2",
    async put(key, bytes) {
      const size = bytes && (bytes.byteLength ?? bytes.length ?? 0);
      if (size > BLOB_MAX_BYTES) {
        const err = new Error(oversizeMessage(size));
        err.kind = "too_large";
        throw err;
      }
      await bucket.put(key, bytes);
      return { key, size };
    },
    async get(key) {
      return (await bucket.get(key)) || null;
    },
    async delete(key) {
      await bucket.delete(key);
    },
    async list(prefix) {
      const names = [];
      let cursor;
      for (let guard = 0; guard < 100; guard++) {
        const page = await bucket.list({ prefix, cursor });
        for (const o of page.objects || []) names.push(o.key);
        if (!page.truncated) break;
        cursor = page.cursor;
      }
      return names;
    },
  };
}

/** الواجهة الوحيدة اللي الكود بيتعامل بيها. */
export function blobs(env) {
  if (env && env.VIDEOS) return r2Backend(env.VIDEOS);
  return kvBackend(env.KV);
}
