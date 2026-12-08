/**
 * HTTP routes and the cron runner for the quranreels autopilot.
 *
 * Mount from src/worker.js:
 *   const out = await handleAutopilot(request, env, url);
 *   if (out) return out;
 * and from the scheduled handler:
 *   ctx.waitUntil(runAutopilot(env));
 */

import { dueSlot, nextSlot, missedSlots, localDayKey, shiftDay } from "./schedule.mjs";
import { reserveUpload, releaseUpload, readUsage, readMinuteUsage, projectOf, quotaDayKey, DAILY_UPLOAD_CAP, MINUTE_UPLOAD_CAP, MAX_ACCOUNTS_PER_PROJECT } from "./quota.mjs";
import { seal, open, b64urlEncode, b64urlDecode } from "./tokens.mjs";
import { requireUser } from "./firebase-auth.mjs";
import { autoEnableOnLink, markLinked } from "./firstlink.mjs";

/* خطاف للاختبار المحلي فقط (tests/oauth_harness): الإنتاج مبيندهوش أبدًا،
   فمفيش أي طريقة من الشبكة تتحكم في التحقق من المستخدم. */
let verifyUser = (request, env) => requireUser(request, env);
export function __setUserVerifierForTests(fn) { verifyUser = fn; }
import * as YT from "./youtube.mjs";
import * as S from "./store.mjs";
import {
  autoUploadGate, visibilityFor, uploadedCount, logUpload, readKillSwitch,
  readUploadLog, getPublishConsent, setPublishConsent, setKillSwitch, setAutopilotSwitch, readAutopilotSwitch, consentId,
} from "./consent.mjs";
import { blobs, BLOB_MAX_BYTES, oversizeMessage, sizeLabel } from "./blobstore.mjs";
import { readLegacy, writeLegacy, normalizeTemplate, FIXED_RECITER, CONTENT_MODES, PRIVACY } from "./legacy.mjs";

const MAX_BODY = 8 * 1024 * 1024; // metadata only; the video bytes go to R2
const UPLOAD_LEASE_MS = 30 * 60 * 1000;
const BACKOFF_MS = [60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000];
const MAX_ATTEMPTS = 3;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function redirect(location) {
  return new Response(null, { status: 302, headers: { location } });
}

/* ---------------------------------------------------------------- OAuth state */

async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signState(env, payload) {
  const body = b64urlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(env.OAUTH_STATE_KEY), new TextEncoder().encode(body));
  return `${body}.${b64urlEncode(new Uint8Array(sig))}`;
}

export async function readState(env, state) {
  const parts = String(state || "").split(".");
  if (parts.length !== 2) return null;
  const ok = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(env.OAUTH_STATE_KEY),
    b64urlDecode(parts[1]),
    new TextEncoder().encode(parts[0]),
  );
  if (!ok) return null;
  let payload;
  try { payload = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[0]))); } catch { return null; }
  if (!payload?.uid || typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
  return payload;
}

function redirectUri(env, url) {
  return env.OAUTH_REDIRECT_URI || `${url.origin}/api/oauth/callback`;
}

/**
 * Starts the Google consent flow.
 * `?json=1` (or POST) returns { url } so the page can send the Bearer token in a
 * header and then navigate itself; without it the endpoint redirects, which only
 * works for a caller that already has a session cookie.
 */
async function oauthStart(request, env, url) {
  const uid = await verifyUser(request, env);
  if (!uid) return json(401, { error: "سجل الدخول أولًا" });
  if (!env.GOOGLE_CLIENT_ID || !env.OAUTH_STATE_KEY) return json(503, { error: "إعداد جوجل غير مكتمل على الخادم" });
  const state = await signState(env, { uid, exp: Date.now() + 10 * 60 * 1000, n: crypto.randomUUID() });
  const target = YT.buildAuthUrl({
    clientId: env.GOOGLE_CLIENT_ID,
    redirectUri: redirectUri(env, url),
    state,
  });
  const wantsJson = url.searchParams.get("json") === "1" || request.method === "POST";
  return wantsJson ? json(200, { url: target }) : redirect(target);
}

async function oauthCallback(request, env, url) {
  const code = url.searchParams.get("code") || "";
  const error = url.searchParams.get("error") || "";
  const payload = await readState(env, url.searchParams.get("state"));
  if (!payload) return json(400, { error: "حالة OAuth غير صالحة أو منتهية — ابدأ الربط من جديد" });
  const back = (q) => redirect(`${url.origin}/account?youtube=${q}`);
  if (error) return back("denied");
  if (!code) return back("missing_code");
  try {
    const tokens = await YT.exchangeCode({
      code,
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      redirectUri: redirectUri(env, url),
    });
    if (!tokens.refresh_token) return back("no_refresh_token");
    const channel = await YT.fetchChannel({ accessToken: tokens.access_token });
    await S.saveConnection(env.KV, payload.uid, {
      platform: "youtube",
      channel_id: channel.id,
      channel_title: channel.title,
      refresh_token: await seal(env.TOKEN_KEY || env.TOKEN_ENC_KEY, tokens.refresh_token),
      scope: tokens.scope || YT.SCOPES,
      status: "connected",
      connected_at: new Date().toISOString(),
      last_error: null,
    });
    await S.notify(env.KV, payload.uid, { kind: "connected", text: `تم ربط قناة يوتيوب: ${channel.title}` });
    /* أول ربط بس هو اللي بيفعّل الأتمتة (المستخدم طلب «اربط قناتك وينزل لوحده»).
     * إعادة الربط أو تجديد توكن جوجل ممنوع يفعّل أي حاجة: اللي وقف يفضل واقف.
     * الخصوصية مش بتتغيّر هنا: القالب بيفضل على "خاص" لحد ما هو يغيّرها بنفسه. */
    const enabledUsers = await S.listEnabledUsers(env.KV);
    const verdict = await autoEnableOnLink({ kv: env.KV, uid: payload.uid, enabledUsers, cap: MAX_ACCOUNTS_PER_PROJECT });
    if (verdict.reason === "cap") return back("connected_cap");
    if (verdict.reason !== "first") return back("relinked");
    const settings = await S.forceSettings(env.KV, payload.uid, { enabled: true });
    await writeLegacy(env.KV, payload.uid, {
      enabled: true,
      per_day: settings.per_day,
      start_hour: settings.start_hour,
      tz: settings.tz,
    });
    await markLinked({ kv: env.KV, uid: payload.uid });
    return back("connected");
  } catch (e) {
    await S.notify(env.KV, payload.uid, { kind: "connect_failed", text: `فشل ربط القناة: ${String(e.message || e).slice(0, 160)}` });
    return back("failed");
  }
}

/* ------------------------------------------------------------------ settings */

async function accessTokenFor(env, conn, fetchImpl = fetch) {
  const refreshToken = await open(env.TOKEN_KEY || env.TOKEN_ENC_KEY, conn.refresh_token);
  const t = await YT.refreshAccessToken({
    refreshToken,
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    fetchImpl,
  });
  return t.access_token;
}

/** Slots the panel shows as skipped/failed instead of silently missing. */
async function missedForDay(kv, uid, settings, now) {
  const today = localDayKey(now, settings.tz);
  const records = {
    ...(await S.getDaySlots(kv, uid, shiftDay(today, -1))),
    ...(await S.getDaySlots(kv, uid, today)),
  };
  return Object.values(records)
    .filter(rec => rec && ["skipped", "failed", "unknown"].includes(rec.state))
    .map(rec => ({ slot: rec.slot, state: rec.state, reason: rec.reason || null, at: rec.at || rec.publish_at || null }))
    .sort((a, b) => String(a.slot).localeCompare(String(b.slot)));
}

/** حالة الإعداد اللي المستخدم لازم يشوفها: تخزين الفيديو وقفل السلوتات. */
function healthOf(env) {
  const storage = !!env.KV;
  const lock = !!env.DB;
  return { ok: storage && lock, storage, lock };
}

/** العدّاد وقف: config_error مرة واحدة في اليوم لكل مشروع، مش لكل محاولة. */
async function warnQuotaStop(env, now, reserved) {
  const project = projectOf(env);
  const flag = `ap:health:quota:${project}:${quotaDayKey(now)}:${reserved.reason || "day"}`;
  if (await env.KV.get(flag)) return;
  await env.KV.put(flag, "1");
  const text = reserved.reason === "minute"
    ? `الأتمتة وقفت مؤقتًا: عدّاد الرفع وصل ${MINUTE_UPLOAD_CAP} في الدقيقة لمشروع ${project}. هتكمل لوحدها بعد دقيقة.`
    : `الأتمتة وقفت لحد بكرة: عدّاد الرفع وصل الحد اليومي لمشروع ${project} (${reserved.used} من ${reserved.ceiling}).`;
  for (const uid of await S.listEnabledUsers(env.KV)) {
    await S.notify(env.KV, uid, { kind: "config_error", text });
  }
}

/** تحذير يومي واحد لكل مستخدم مفعّل لما قفل السلوتات ناقص. */
async function warnMissingLock(env, now) {
  const flag = `ap:health:missing_lock:${now.toISOString().slice(0, 10)}`;
  if (await env.KV.get(flag)) return;
  await env.KV.put(flag, "1");
  for (const uid of await S.listEnabledUsers(env.KV)) {
    await S.notify(env.KV, uid, {
      kind: "config_error",
      text: "الأتمتة متوقفة: إعداد على السيرفر ناقص، ومفيش نشر لحد ما يتصلّح. كلّمنا على support@chatora.us.ci",
    });
  }
}

/** اللي المولّد (GitHub Actions) بيقره من ap:<uid> — الصفحة بتعرضه وتكتبه. */
async function generatorView(kv, uid, settings) {
  const rec = await readLegacy(kv, uid);
  const t = rec ? rec.template : normalizeTemplate({});
  return {
    enabled: !!(rec && rec.enabled),
    per_day: rec ? rec.per_day : settings.per_day,
    start_hour: rec ? rec.start_hour : settings.start_hour,
    reciter: FIXED_RECITER.id,
    reciter_name: FIXED_RECITER.name,
    content_mode: t.content_mode,
    privacy: t.privacy,
    last_video: (rec && rec.last_video) || "",
    last_status: (rec && rec.last_status) || "",
    last_error: (rec && rec.last_error) || "",
    needs_reauth: !!(rec && rec.needs_reauth),
    last_day: (rec && rec.last_day) || "",
    options: { content_modes: CONTENT_MODES, privacy: PRIVACY },
  };
}

async function autopilotApi(request, env, url) {
  const uid = await verifyUser(request, env);
  if (!uid) return json(401, { error: "سجل الدخول أولًا" });

  if (request.method === "GET") {
    const settings = await S.getSettings(env.KV, uid);
    const conn = await S.getConnection(env.KV, uid);
    const library = await S.getLibrary(env.KV, uid);
    const now = new Date();
    const next = nextSlot(settings, now);
    return json(200, {
      settings,
      connection: conn ? { status: conn.status, channel_id: conn.channel_id, channel_title: conn.channel_title, connected_at: conn.connected_at } : null,
      library: { total: library.length, unused: library.filter(v => !v.used_at).length },
      next_slot: next ? { key: next.key, at: next.at.toISOString() } : null,
      quota: {
        used: await readUsage(env.KV, now, { projectId: projectOf(env) }),
        minute_used: await readMinuteUsage(env.KV, now, { projectId: projectOf(env) }),
        cap: DAILY_UPLOAD_CAP,
        minute_cap: MINUTE_UPLOAD_CAP,
        project: projectOf(env),
      },
      health: healthOf(env),
      generator: await generatorView(env.KV, uid, settings),
      missed: await missedForDay(env.KV, uid, settings, now),
      consent: await getPublishConsent(env.KV, uid),
      autopilot_switch: await readAutopilotSwitch(env.KV, uid),
      kill_switch: await readKillSwitch(env.KV),
      uploads: await readUploadLog(env.KV, uid),
      notifications: await S.getNotifications(env.KV, uid),
    });
  }

  if (request.method !== "POST") return json(405, { error: "method" });

  let body;
  try { body = await request.json(); } catch { return json(400, { error: "طلب غير صالح" }); }

  if (body.action === "set_enabled") {
    if (typeof body.enabled !== "boolean") return json(400, { error: "حالة الأتمتة غير صالحة" });
    const conn = await S.getConnection(env.KV, uid);
    if (body.enabled && (!conn || conn.status !== "connected")) return json(409, { error: "اربط قناة يوتيوب الأول" });
    if (body.enabled) {
      const enabled = await S.listEnabledUsers(env.KV);
      if (!enabled.includes(uid) && enabled.length >= MAX_ACCOUNTS_PER_PROJECT) {
        return json(409, {
          code: "project_cap",
          error: `وصلنا سقف ${MAX_ACCOUNTS_PER_PROJECT} حساب على مشروع رفع واحد (١٠٠ رفعة/يوم ÷ ٣ فيديوهات). محتاج مشروع رفع تاني أو حصة أكبر.`,
        });
      }
    }
    const out = await S.saveSettings(env.KV, uid, { enabled: body.enabled }, body.expected_revision ?? null);
    if (!out.ok) return json(409, { code: "revision_required", error: "حدّث الصفحة قبل الحفظ", settings: out.current });
    /* نفس الحالة على السجل اللي المولّد بيقره، وإلا الصفحة تقول شغّال والمولّد واقف. */
    const legacy = await writeLegacy(env.KV, uid, {
      enabled: body.enabled,
      per_day: out.settings.per_day,
      start_hour: out.settings.start_hour,
      tz: out.settings.tz,
    });
    return json(200, { settings: out.settings, generator: await generatorView(env.KV, uid, out.settings), legacy_enabled: legacy.enabled });
  }

  if (body.action === "set_publish_consent") {
    const conn = await S.getConnection(env.KV, uid);
    if (!conn || conn.status !== "connected") return json(409, { error: "اربط قناة يوتيوب الأول" });
    const out = await setPublishConsent(env.KV, uid, {
      channel_title: body.channel_title || conn.channel_title,
      per_day: body.per_day,
      visibility: body.visibility,
      now: new Date(),
    });
    if (!out.ok) return json(400, { code: out.reason, error: "موافقة النشر غير مكتملة" });
    return json(200, { consent: out.consent });
  }

  if (body.action === "set_autopilot") {
    if (typeof body.on !== "boolean") return json(400, { error: "حالة الأتمتة غير صالحة" });
    const out = await setAutopilotSwitch(env.KV, uid, body.on);
    if (!out.ok) return json(409, { code: out.reason, error: "محتاج موافقة نشر الأول" });
    return json(200, { autopilot_switch: out.on });
  }

  if (body.action === "set_kill_switch") {
    if (typeof body.on !== "boolean") return json(400, { error: "حالة مفتاح الإيقاف غير صالحة" });
    const out = await setKillSwitch(env.KV, body.on, { by: uid });
    return json(200, { kill_switch: out });
  }

  if (body.action === "save") {
    const out = await S.saveSettings(env.KV, uid, {
      per_day: body.per_day,
      start_hour: body.start_hour,
      tz: body.tz,
    }, body.expected_revision ?? null);
    if (!out.ok) return json(409, { code: "revision_required", error: "حدّث الصفحة قبل الحفظ", settings: out.current });
    const cur = await readLegacy(env.KV, uid);
    const template = normalizeTemplate({
      ...(cur ? cur.template : {}),
      ...(body.reciter !== undefined ? { reciter: body.reciter } : {}),
      ...(body.content_mode !== undefined ? { content_mode: body.content_mode } : {}),
      ...(body.privacy !== undefined ? { privacy: body.privacy } : {}),
    });
    await writeLegacy(env.KV, uid, {
      per_day: out.settings.per_day,
      start_hour: out.settings.start_hour,
      tz: out.settings.tz,
      template,
    });
    return json(200, { settings: out.settings, generator: await generatorView(env.KV, uid, out.settings) });
  }

  if (body.action === "delete_all") {
    /* Self-serve deletion behind the privacy promise: needs an explicit confirmation
     * string so a stray click cannot wipe a user's library. */
    if (body.confirm !== "DELETE") return json(400, { error: 'للتأكيد اكتب confirm:"DELETE"' });
    const out = await S.purgeUser(env, uid);
    return json(200, { ok: true, ...out });
  }

  if (body.action === "disconnect") {
    await S.dropConnection(env.KV, uid);
    await S.forceSettings(env.KV, uid, { enabled: false });
    await writeLegacy(env.KV, uid, { enabled: false });
    return json(200, { ok: true });
  }

  return json(400, { error: "action غير معروف" });
}

/* -------------------------------------------------------------------- library */

async function publishApi(request, env) {
  const uid = await verifyUser(request, env);
  if (!uid) return json(401, { error: "سجل الدخول أولًا" });
  if (request.method !== "POST") return json(405, { error: "method" });

  const ct = request.headers.get("content-type") || "";

  // 1) Browser uploads a finished MP4/WebM straight into R2 under the user's prefix.
  if (ct.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("video");
    if (!file || typeof file === "string") return json(400, { error: "ملف الفيديو مطلوب" });
    // الحارس قبل قراءة الملف في الذاكرة وقبل أي كتابة: KV سقفها 25 ميجا للقيمة.
    const declared = Number(file.size || 0);
    if (declared > BLOB_MAX_BYTES) return json(413, { error: oversizeMessage(declared), limit_bytes: BLOB_MAX_BYTES, size_bytes: declared });
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength === 0) return json(400, { error: "ملف فارغ" });
    if (bytes.byteLength > BLOB_MAX_BYTES) return json(413, { error: oversizeMessage(bytes.byteLength), limit_bytes: BLOB_MAX_BYTES, size_bytes: bytes.byteLength });
    const key = `${"vid:"}${uid}/${crypto.randomUUID()}.${/webm/i.test(file.type) ? "webm" : "mp4"}`;
    await blobs(env).put(key, bytes);
    const entry = await S.addToLibrary(env.KV, uid, {
      blob_key: key,
      title: form.get("title"),
      caption: form.get("caption"),
      hashtags: form.get("hashtags"),
      bytes: bytes.byteLength,
      mime: /webm/i.test(file.type) ? "video/webm" : "video/mp4",
      duration_s: form.get("duration_s"),
    });
    return json(200, { video: { id: entry.id, title: entry.title, bytes: entry.bytes } });
  }

  // 2) Publish one library video right now, outside the daily slots.
  let body;
  try { body = await request.json(); } catch { return json(400, { error: "طلب غير صالح" }); }
  if (body.action !== "now" || !body.video_id) return json(400, { error: "action غير معروف" });

  const conn = await S.getConnection(env.KV, uid);
  if (!conn || conn.status !== "connected") return json(409, { error: "اربط قناة يوتيوب الأول" });
  const library = await S.getLibrary(env.KV, uid);
  const video = library.find(v => v.id === body.video_id);
  if (!video) return json(404, { error: "الفيديو غير موجود في المكتبة" });
  if (video.used_at) return json(409, { error: "الفيديو اتنشر قبل كده" });

  const now = new Date();
  const reserved = await reserveUpload(env.KV, now, { projectId: projectOf(env) });
  if (!reserved.ok) return json(429, { error: "حصة الرفع اليومية خلصت — جرّب بكرة" });

  try {
    // نفس قاعدة أول ٣ رفعات بتنطبق على النشر اليدوي كمان
    const consent = (await getPublishConsent(env.KV, uid)) || { visibility: "private" };
    const visibility = visibilityFor(consent, await uploadedCount(env.KV, uid));
    const out = await uploadOne(env, uid, conn, video, new Date(now.getTime() + 60 * 1000), visibility);
    await logUpload(env.KV, uid, { video_id: out.videoId, url: out.url, visibility, consent_id: await consentId(consent), title: video.title, at: now.toISOString(), slot: "manual" }, { now });
    return json(200, { ok: true, visibility, ...out });
  } catch (e) {
    await releaseUpload(env.KV, now, { projectId: projectOf(env) });
    return json(502, { error: String(e.message || e).slice(0, 200), kind: e.kind || "unknown" });
  }
}

/* --------------------------------------------------------------------- upload */

async function uploadOne(env, uid, conn, video, publishAt, visibility, fetchImpl = fetch) {
  const key = S.blobKeyOf(video);
  const object = key ? await blobs(env).get(key) : null;
  if (!object) {
    /* KV بتقرأ eventual: الفيديو المرفوع من المتصفح ممكن مايبانش لثواني في مركز
     * بيانات تاني، فده خطأ يستاهل إعادة محاولة مش فشل نهائي. */
    throw Object.assign(
      new Error("ملف الفيديو لسه مابانش في التخزين — إعادة محاولة"),
      { kind: "retry", phase: "init" },
    );
  }
  const bytes = await object.arrayBuffer();
  const accessToken = await accessTokenFor(env, conn, fetchImpl);
  const out = await YT.uploadVideo({
    visibility,
    accessToken,
    bytes,
    mimeType: video.mime || "video/mp4",
    meta: { title: video.title, description: video.caption, tags: video.hashtags },
    publishAt,
    fetchImpl,
  });
  await S.markVideoUsed(env.KV, uid, video.id, new Date().toISOString(), { yt_id: out.videoId, url: out.url });
  /* بعد رفع ناجح البلوب مالوش لازمة: بنمسحه فورًا ونسيب الميتاداتا بس (كيلوبايتات).
   * لو المسح فشل، التنظيف اليومي بيعوّضه. */
  try { await blobs(env).delete(key); } catch { /* retentionSweep بيعوّض */ }
  return out;
}

/* ----------------------------------------------------------------------- cron */

function backoffFor(attempts) {
  return BACKOFF_MS[Math.min(attempts, BACKOFF_MS.length - 1)];
}

/**
 * One cron pass. Safe to run every 5-15 minutes: each slot is claimed before the
 * upload and a claim older than UPLOAD_LEASE_MS is treated as ambiguous, never
 * retried automatically.
 */
export async function runAutopilot(env, now = new Date(), { fetchImpl = fetch } = {}) {
  const summary = { at: now.toISOString(), users: 0, uploaded: 0, deferred: 0, failed: 0, skipped: 0, missed: 0, quota_used: 0 };
  if (!env.KV || !env.DB) {
    /* الإعداد الناقص لازم يبان للمستخدم مش يفضل في اللوج بس. */
    if (env.KV && !env.DB) await warnMissingLock(env, now);
    return { ...summary, error: "bindings_missing", health: healthOf(env) };
  }

  const users = await S.listEnabledUsers(env.KV);
  summary.users = users.length;

  for (const uid of users) {
    const settings = await S.getSettings(env.KV, uid);
    if (!settings.enabled) { summary.skipped++; continue; }

    const conn = await S.getConnection(env.KV, uid);
    if (!conn || conn.status !== "connected") {
      await S.notify(env.KV, uid, { kind: "needs_reconnect", text: "الأتمتة متوقفة: اربط قناة يوتيوب تاني." });
      summary.skipped++;
      continue;
    }

    const today = localDayKey(now, settings.tz);
    const yesterday = shiftDay(today, -1);
    const slots = { ...(await S.getDaySlots(env.KV, uid, yesterday)), ...(await S.getDaySlots(env.KV, uid, today)) };
    const processed = new Set(Object.entries(slots)
      .filter(([, rec]) => rec && rec.state !== "retry")
      .map(([hour, rec]) => rec.slot || `${rec.slot_day || ""}T${hour}`));

    /* A slot whose 2-hour window closed with no record at all is marked skipped and
     * surfaced to the user, so a video never just goes missing from the schedule. */
    const since = Date.parse(settings.updated_at || 0) || 0; // لا نعلّم سلوتات قبل ما المستخدم يشغّل الأتمتة
    for (const slot of missedSlots(settings, now)) {
      if (slot.at.getTime() < since) continue;
      if (await S.getSlot(env.KV, uid, slot.key)) continue;
      await S.putSlot(env.KV, uid, slot.key, {
        state: "skipped", reason: "no_attempt", at: slot.at.toISOString(), marked_at: now.toISOString(),
      });
      await S.notify(env.KV, uid, {
        kind: "slot_skipped", slot: slot.key,
        text: `سلوت \u2066${slot.key.replace("T", " ")}\u2069 عدّى من غير رفع — الفيديو ده مش هيتنشر.`,
      });
      summary.missed++;
    }

    const due = dueSlot(settings, now, processed);
    if (!due) { summary.skipped++; continue; }

    const record = await S.getSlot(env.KV, uid, due.key);

    if (record?.state === "uploading") {
      const age = now.getTime() - Date.parse(record.claimed_at || 0);
      if (age > UPLOAD_LEASE_MS) {
        await S.putSlot(env.KV, uid, due.key, { ...record, state: "unknown" });
        await S.notify(env.KV, uid, { kind: "needs_review", slot: due.key, text: "محاولة رفع قديمة اتقطعت — راجع يوتيوب قبل أي إعادة." });
        summary.failed++;
      } else {
        summary.skipped++;
      }
      continue;
    }

    if (record?.state === "retry" && Date.parse(record.next_attempt_at || 0) > now.getTime()) {
      summary.skipped++;
      continue;
    }

    const library = await S.getLibrary(env.KV, uid);
    const video = S.pickNextVideo(library);
    if (!video) {
      await S.notify(env.KV, uid, { kind: "empty_library", text: "المكتبة فاضية — أنشئ فيديوهات جديدة عشان الأتمتة تكمل." });
      await logUpload(env.KV, uid, { skipped: true, reason: "empty_library", slot: due.key }, { now });
      summary.skipped++;
      continue;
    }

    /* بوابات النشر: مفتاح إيقاف عام، مفتاح تشغيل لكل حساب، وموافقة نشر مكتوبة.
     * كل تخطي بيتسجل بسببه في سجل النشر — صفر صفوف مش إجابة. */
    const gate = await autoUploadGate(env.KV, uid, { enabled: !!settings.enabled });
    if (!gate.ok) {
      await logUpload(env.KV, uid, { skipped: true, reason: gate.reason, slot: due.key, video_id: video.id, title: video.title }, { now });
      if (gate.reason === "kill_switch") summary.killed = (summary.killed || 0) + 1;
      else summary.gated = (summary.gated || 0) + 1;
      if (gate.reason === "consent_required") {
        const ch = conn?.channel_title || "قناتك";
        await S.notify(env.KV, uid, {
          kind: "action_required", needs: "publish_consent", slot: due.key,
          text: `محتاج موافقة نشر على القناة «${ch}» — من غيرها مفيش رفع تلقائي. الموافقة بتتاخد مرة واحدة: القناة، عدد الفيديوهات في اليوم، والظهور.`,
        });
      }
      continue;
    }
    const visibility = visibilityFor(gate.consent, await uploadedCount(env.KV, uid));

    /* One atomic claim per slot: a second cron invocation at the same instant
     * cannot claim it, so the slot is uploaded exactly once. */
    const claim = await S.claimSlot(env, uid, due.key);
    if (!claim.claimed) { summary.skipped++; continue; }

    const reserved = await reserveUpload(env.KV, now, { projectId: projectOf(env) });
    summary.quota_used = reserved.used;
    if (!reserved.ok) {
      await S.releaseSlotClaim(env, uid, due.key, claim.token);
      await warnQuotaStop(env, now, reserved);
      await S.notify(env.KV, uid, { kind: "quota", text: "حصة الرفع اليومية خلصت — الفيديوهات هتتنشر بكرة." });
      summary.deferred++;
      continue;
    }

    const attempts = Number(record?.attempts || 0);
    await S.putSlot(env.KV, uid, due.key, {
      state: "uploading", video_id: video.id, attempts: attempts + 1,
      claimed_at: now.toISOString(), publish_at: due.at.toISOString(),
    });

    try {
      const out = await uploadOne(env, uid, conn, video, due.at, visibility, fetchImpl);
      await S.putSlot(env.KV, uid, due.key, {
        state: "done", video_id: video.id, attempts: attempts + 1,
        yt_id: out.videoId, url: out.url, publish_at: due.at.toISOString(), at: now.toISOString(),
      });
      await logUpload(env.KV, uid, { video_id: out.videoId, url: out.url, visibility, consent_id: await consentId(gate.consent), slot: due.key, title: video.title, at: now.toISOString() }, { now });
      await S.notify(env.KV, uid, { kind: "uploaded", slot: due.key, url: out.url, text: `تم رفع فيديو وجدولته \u2066${due.key.replace("T", " ")}\u2069 (${visibility})` });
      summary.uploaded++;
    } catch (e) {
      const kind = e.kind || "retry";
      const phase = e.phase || "init";
      const message = String(e.message || e).slice(0, 200);
      const ambiguous = kind === "unknown" || phase === "put";

      if (kind === "auth") {
        await releaseUpload(env.KV, now, { projectId: projectOf(env) });
        await S.releaseSlotClaim(env, uid, due.key, claim.token);
        await S.saveConnection(env.KV, uid, { ...conn, status: "needs_reconnect", last_error: message });
        await S.forceSettings(env.KV, uid, { enabled: false });
        await S.putSlot(env.KV, uid, due.key, { state: "failed", reason: "auth", error: message, attempts: attempts + 1 });
        await S.notify(env.KV, uid, { kind: "needs_reconnect", text: "صلاحية القناة انتهت — أعد ربط يوتيوب والأتمتة هتكمل لوحدها." });
        summary.failed++;
      } else if (kind === "quota") {
        await releaseUpload(env.KV, now, { projectId: projectOf(env) });
        await S.releaseSlotClaim(env, uid, due.key, claim.token);
        await S.putSlot(env.KV, uid, due.key, { state: "failed", reason: "quota", error: message, attempts: attempts + 1 });
        await S.notify(env.KV, uid, { kind: "quota", text: "حصة يوتيوب اليومية خلصت — الفيديو هيتأجل لبكرة." });
        summary.deferred++;
      } else if (ambiguous) {
        // Bytes may have landed: do not retry, ask a human to check the channel.
        await S.putSlot(env.KV, uid, due.key, { state: "unknown", reason: kind, error: message, attempts: attempts + 1 });
        await S.notify(env.KV, uid, { kind: "needs_review", slot: due.key, text: "الرفع اتقطع بعد ما بدأ — راجع القناة قبل إعادة المحاولة." });
        summary.failed++;
      } else if (kind === "retry" && attempts + 1 < MAX_ATTEMPTS) {
        await releaseUpload(env.KV, now, { projectId: projectOf(env) });
        await S.releaseSlotClaim(env, uid, due.key, claim.token);
        const wait = backoffFor(attempts);
        await S.putSlot(env.KV, uid, due.key, {
          state: "retry", video_id: video.id, attempts: attempts + 1, error: message,
          next_attempt_at: new Date(now.getTime() + wait).toISOString(),
        });
        summary.deferred++;
      } else {
        await releaseUpload(env.KV, now, { projectId: projectOf(env) });
        await S.releaseSlotClaim(env, uid, due.key, claim.token);
        await S.putSlot(env.KV, uid, due.key, { state: "failed", reason: kind, error: message, attempts: attempts + 1 });
        await S.notify(env.KV, uid, { kind: "failed", slot: due.key, text: `فشل رفع الفيديو: ${message}` });
        summary.failed++;
      }
    }
  }

  /* Retention runs once a day (first cron pass after 03:00 UTC). */
  if (now.getUTCHours() === 3) {
    const flag = `ap:retention:${now.toISOString().slice(0, 10)}`;
    if (!(await env.KV.get(flag))) {
      await env.KV.put(flag, "1", { expirationTtl: 60 * 60 * 48 });
      try { summary.retention = await S.retentionSweep(env, now); }
      catch (e) { summary.retention_error = String(e && e.message || e).slice(0, 120); }
    }
  }

  return summary;
}

/* -------------------------------------------------------------------- routing */

export async function handleAutopilot(request, env, url) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path === "/api/oauth/start") return oauthStart(request, env, url);
  if (path === "/api/oauth/callback") return oauthCallback(request, env, url);
  if (path === "/api/autopilot") return autopilotApi(request, env, url);
  if (path === "/api/publish") return publishApi(request, env);
  return null;
}
