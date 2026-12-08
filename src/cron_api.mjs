/* توافق رجعي لمسار /api/cron/* القديم.
 *
 * السكربت scripts/gha_autopilot.js (فرع cloudflare-deploy) هو اللي بينادي المسار ده:
 * /api/cron/due بيرجّع السلوتات المستحقة، /api/cron/token بيجيب توكن يوتيوب،
 * /api/cron/done بيسجّل النتيجة. لما اتنقلت الأتمتة لـ src/autopilot/* واتنشر وركر
 * main، المسار ده اختفى والوركر بقى يرجّع 503 لكل /api/ مش معرّف — فالرن فشل.
 *
 * تحذير مهم: الموديل الجديد بيحط مفاتيحه تحت نفس البادئة ap:
 * (ap:index, ap:users, ap:set:<uid>, ap:lib:<uid>, ap:slots:<uid>:<day>, ap:notif:<uid>).
 * عشان كده المسار ده بيقبل بس المفاتيح القديمة ap:<uid> بعد ما يتأكد إن القيمة سجل
 * أتمتة (enabled منطقي)، ومبيكتبش على أي سجل مش متحقق. أي توسيع للفلتر لازم يعدي
 * على مراجعة، وإلا السجلات الجديدة هتتقري كسجلات قديمة وتتكتب تاني بشكل غلط.
 */
import { dueHours, markSlotDone, legacySlotState, normalizeLegacy, slotHours } from "./autopilot/legacy.mjs";

const enc = new TextEncoder();
const dec = new TextDecoder();

const b64u = {
  dec: (str) => {
    const s = atob(String(str).replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(String(str).length / 4) * 4, "="));
    const a = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a;
  },
  enc: (buf) => {
    const a = new Uint8Array(buf);
    let s = "";
    for (const x of a) s += String.fromCharCode(x);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
};

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const json = (status, obj) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

/* مفتاح سجل أتمتة قديم: ap:<uid> وبس. أي نقطتين زيادة (set:/lib:/slots:/notif:) مرفوض. */
const LEGACY_KEY = /^ap:[A-Za-z0-9_-]{3,128}$/;
/* نفس بوابة الساعة القديمة: مفيش سلوتات مستحقة قبل 07:15 بتوقيت القاهرة. */
const DUE_AT_HM = "07:15";

function keyBytes(env) {
  const raw = b64u.dec(String(env.TOKEN_ENC_KEY || env.TOKEN_KEY || "").replace(/\s+/g, ""));
  if (raw.length !== 32) throw new Error("TOKEN_ENC_KEY must be 32 bytes");
  return raw;
}
const aesKey = (env) => crypto.subtle.importKey("raw", keyBytes(env), "AES-GCM", false, ["decrypt"]);
async function open(env, sealed) {
  const [iv, ct] = String(sealed || "").split(".");
  if (!iv || !ct) return "";
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64u.dec(iv) }, await aesKey(env), b64u.dec(ct));
  return dec.decode(pt);
}
async function seal(env, text) {
  const key = await crypto.subtle.importKey("raw", keyBytes(env), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(text));
  return b64u.enc(iv) + "." + b64u.enc(ct);
}

const kvKey = (uid) => "u:" + uid;
const apKey = (uid) => "ap:" + uid;
async function load(env, uid) {
  const v = await env.KV.get(kvKey(uid), "json");
  return v && Array.isArray(v.conns) ? v : { conns: [] };
}
const save = (env, uid, rec) => env.KV.put(kvKey(uid), JSON.stringify(rec));

const cairoDay = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const cairoHM = (d = new Date()) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);

async function sameSecret(a, b) {
  const [x, y] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(String(a))),
    crypto.subtle.digest("SHA-256", enc.encode(String(b))),
  ]);
  const ux = new Uint8Array(x);
  const uy = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < ux.length; i++) d |= ux[i] ^ uy[i];
  return d === 0;
}

async function freshToken(env, uid, id) {
  const rec = await load(env, uid);
  const c = id ? rec.conns.find((x) => x.id === id) : rec.conns.find((x) => x.is_default) || rec.conns[0];
  if (!c) return { status: 404, error: "لا توجد قناة مرتبطة" };
  if (c.expires_at > Date.now() + 90e3) return { conn: c, token: await open(env, c.access) };
  if (!c.refresh) return { status: 409, error: "انتهى الربط؛ أعد ربط القناة" };
  const r = await fetch(TOKEN_URL, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: await open(env, c.refresh),
      grant_type: "refresh_token",
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token)
    return { status: j.error === "invalid_grant" ? 409 : 502, error: j.error === "invalid_grant" ? "انتهى الربط؛ أعد ربط القناة" : "تعذّر تجديد الجلسة" };
  c.access = await seal(env, j.access_token);
  c.expires_at = Date.now() + (Number(j.expires_in) || 3600) * 1000;
  c.updated_at = new Date().toISOString();
  await save(env, uid, rec);
  return { conn: c, token: j.access_token };
}

async function body(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

const isLegacyRecord = (rec) => !!rec && typeof rec === "object" && !Array.isArray(rec) && typeof rec.enabled === "boolean";

export async function handleCronApi(request, env, p, { now = new Date() } = {}) {
  if (!p.startsWith("/api/cron/")) return null;

  const sec = String(env.CRON_SECRET || "");
  const got = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (sec.length < 24 || !got || !(await sameSecret(got, sec))) return json(401, { error: "unauthorized" });
  if (!env.KV) return json(503, { error: "unavailable" });

  const today = cairoDay(now);

  if (p === "/api/cron/due" && request.method === "GET") {
    const due = [];
    const hm = cairoHM(now);
    const list = await env.KV.list({ prefix: "ap:", limit: 200 });
    for (const k of list.keys) {
      if (due.length >= 3) break;
      /* الفلتر قبل القراءة والكتابة: مفاتيح الموديل الجديد بتتخطى من غير لمس. */
      if (!LEGACY_KEY.test(k.name)) continue;
      const rec = await env.KV.get(k.name, "json");
      if (!isLegacyRecord(rec)) continue;
      if (!rec.enabled || rec.last_day === today || (rec.claim_until || 0) > now.getTime() || ((rec.attempts || 0) >= 3 && rec.attempt_day === today) || hm < DUE_AT_HM) continue;
      const full = normalizeLegacy(rec, k.name.slice(3));
      const hours = dueHours(full, now);
      if (!hours.length) continue;
      /* المكتبة الأول: لو المستخدم رافع فيديو جاهز، الوركر هو اللي بينشره (كل ١٥ دقيقة)،
       * والمولّد ميعملش واحد تاني في نفس الوقت. قراءة بس — مفيش كتابة على مفاتيح الموديل الجديد. */
      const lib = await env.KV.get(`ap:lib:${full.uid}`, "json");
      if (Array.isArray(lib) && lib.some((v) => v && !v.used_at)) continue;
      /* ولا سلوت الوركر سجّله النهاردة. */
      const workerSlots = await legacySlotState(env.KV, full.uid, today);
      const taken = new Set(Object.entries(workerSlots)
        .filter(([, v]) => v && v.state !== "retry")
        .map(([hour]) => Number(hour)));
      const free = hours.filter((h) => !taken.has(h));
      if (!free.length) continue;
      const hour = free[0];
      const claim = now.getTime() + 90 * 60e3;
      rec.claim_until = claim;
      rec.pending = [...(Array.isArray(rec.pending) ? rec.pending : []), { hour, slot: `${today}T${String(hour).padStart(2, "0")}`, claim_until: claim }];
      await env.KV.put(k.name, JSON.stringify(rec));
      due.push({ uid: full.uid, template: full.template, revision: rec.settings_revision, slot: `${today}T${String(hour).padStart(2, "0")}` });
    }
    return json(200, { day: today, due });
  }

  if (request.method !== "POST") return json(405, { error: "method" });
  const b = await body(request);
  const uid = String(b.uid || "");
  if (!/^[A-Za-z0-9_-]{3,128}$/.test(uid)) return json(400, { error: "uid" });

  if (p === "/api/cron/token") {
    const rec = await env.KV.get(apKey(uid), "json");
    if (!isLegacyRecord(rec) || !rec.enabled) return json(409, { error: "not enabled" });
    const r = await freshToken(env, uid, "");
    if (!r.token) {
      if (r.status === 404) {
        rec.enabled = false;
        rec.last_status = "no_channel";
        rec.claim_until = 0;
        await env.KV.put(apKey(uid), JSON.stringify(rec));
      }
      if (r.status === 409) {
        rec.needs_reauth = true;
        await env.KV.put(apKey(uid), JSON.stringify(rec));
      }
      return json(r.status || 500, { error: r.error });
    }
    return json(200, { access_token: r.token, channel: r.conn.account_name });
  }

  if (p === "/api/cron/done") {
    const rec = await env.KV.get(apKey(uid), "json");
    if (!isLegacyRecord(rec)) return json(404, { error: "none" });
    const ok = b.ok === true && /^[A-Za-z0-9_-]{6,20}$/.test(String(b.video_id || ""));
    if (rec.attempt_day !== today) {
      rec.attempt_day = today;
      rec.attempts = 0;
    }
    rec.attempts = (rec.attempts || 0) + 1;
    rec.claim_until = 0;
    /* السكربت بينادي done بعد كل عنصر بالترتيب، فبنقفل أقدم claim مفتوح. */
    const pending = Array.isArray(rec.pending) ? rec.pending.slice() : [];
    const claimed = pending.shift();
    rec.pending = pending;
    if (ok) {
      rec.needs_reauth = false;
      rec.last_video = String(b.video_id);
      rec.last_status = "ok";
      rec.last_error = "";
      if (claimed && Number.isFinite(Number(claimed.hour))) {
        const marked = markSlotDone(normalizeLegacy(rec, uid), Number(claimed.hour), today);
        rec.slots = marked.slots;
        const all = slotHours(rec.per_day, rec.start_hour).every((h) => rec.slots.hours.includes(h));
        if (all) rec.last_day = today;
      } else {
        rec.last_day = today;
      }
    } else {
      rec.last_status = "failed";
      rec.last_error = String(b.error || "failed").slice(0, 200);
      if (rec.attempts >= 3) rec.last_day = today;
    }
    await env.KV.put(apKey(uid), JSON.stringify(rec));
    return json(200, { ok: true });
  }

  return json(404, { error: "unknown" });
}
