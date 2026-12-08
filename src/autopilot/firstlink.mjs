/**
 * أول ربط بس هو اللي بيفعّل الأتمتة.
 * ------------------------------------------------------------
 * المستخدم طلب «اربط قناتك وينزل لوحده»، والحاجة دي بتتحقق في أول ربط.
 * بعد كده: إعادة الربط أو تجديد توكن جوجل ممنوع يفعّل أي حاجة — اللي وقف
 * يفضل واقف. العلامة `ap:ever:<uid>` مش بتتمسح لما القناة تت فصل، فهي اللي
 * بتفرّق بين أول ربط وإعادة ربط.
 */

const everKey = (uid) => `ap:ever:${uid}`;

/**
 * @returns {{enable:boolean, reason:"first"|"relinked"|"cap"|"no_uid"}}
 *   first    → أول ربط: ينفع نفعّل
 *   relinked → ربط تاني: منلمسش حالة التفعيل زي ما هي
 *   cap      → أول ربط بس مشروع الرفع واصل سقف الحسابات: منفعّلش ومنحطّش العلامة،
 *              عشان لو المساحة اتحرّرت يقدر يفعّل بعدها
 */
export async function autoEnableOnLink({ kv, uid, enabledUsers = [], cap = Infinity }) {
  if (!uid) return { enable: false, reason: "no_uid" };
  if (await kv.get(everKey(uid))) return { enable: false, reason: "relinked" };
  if (!enabledUsers.includes(uid) && enabledUsers.length >= cap) return { enable: false, reason: "cap" };
  return { enable: true, reason: "first" };
}

/** تتكتب بعد التفعيل الفعلي بس، فمش بتمنع محاولة تانية لو الأولى فشلت. */
export async function markLinked({ kv, uid, now = new Date() }) {
  if (!uid) return;
  await kv.put(everKey(uid), now.toISOString());
}
