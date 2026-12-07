/**
 * KV-backed state for the autopilot.
 *
 * Everything a user owns lives under a per-user key; the only global keys are the
 * enabled-user index and the daily upload counter. Values are JSON, written whole,
 * because KV has no partial update.
 */

import { normalizeSettings } from "./schedule.mjs";

import { blobs, LOCK_PREFIX } from "./blobstore.mjs";

export const K = {
  index: "ap:index",
  users: "ap:users",
  conn: uid => `yt:conn:${uid}`,
  settings: uid => `ap:set:${uid}`,
  library: uid => `ap:lib:${uid}`,
  slot: (uid, day) => `ap:slots:${uid}:${day}`,
  notif: uid => `ap:notif:${uid}`,
};

export const MAX_LIBRARY = 60;
export const MAX_NOTIFICATIONS = 20;

export async function getJson(kv, key, fallback = null) {
  const raw = await kv.get(key);
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

export async function putJson(kv, key, value) {
  await kv.put(key, JSON.stringify(value));
  return value;
}

export function newRevision() {
  return crypto.randomUUID();
}

export async function listEnabledUsers(kv) {
  const list = await getJson(kv, K.index, []);
  return Array.isArray(list) ? list : [];
}

export async function addToIndex(kv, uid) {
  const list = await listEnabledUsers(kv);
  if (!list.includes(uid)) await putJson(kv, K.index, [...list, uid]);
}

export async function removeFromIndex(kv, uid) {
  const list = await listEnabledUsers(kv);
  if (list.includes(uid)) await putJson(kv, K.index, list.filter(x => x !== uid));
}

/** Every user who has ever stored data, including ones who later disabled autopilot. */
export async function listUsers(kv) {
  const list = await getJson(kv, K.users, []);
  return Array.isArray(list) ? list : [];
}

export async function addToUsers(kv, uid) {
  const list = await listUsers(kv);
  if (!list.includes(uid)) await putJson(kv, K.users, [...list, uid]);
}

export async function removeFromUsers(kv, uid) {
  const list = await listUsers(kv);
  if (list.includes(uid)) await putJson(kv, K.users, list.filter(x => x !== uid));
}

/** KV list() with pagination, used for prefix sweeps (slot logs). */
export async function listKeys(kv, prefix) {
  const names = [];
  let cursor;
  do {
    const page = await kv.list({ prefix, cursor });
    for (const k of page.keys || []) names.push(k.name);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return names;
}

export async function getSettings(kv, uid) {
  const stored = await getJson(kv, K.settings(uid), null);
  const settings = normalizeSettings(stored || {});
  return { ...settings, revision: stored?.revision || null, updated_at: stored?.updated_at || null };
}

/** Optimistic-concurrency save: a stale revision is rejected instead of overwriting. */
export async function saveSettings(kv, uid, patch, expectedRevision) {
  const current = await getSettings(kv, uid);
  if (current.revision && current.revision !== expectedRevision) {
    return { ok: false, conflict: true, current };
  }
  const merged = normalizeSettings({ ...current, ...patch });
  const next = { ...merged, revision: newRevision(), updated_at: new Date().toISOString() };
  await putJson(kv, K.settings(uid), next);
  if (next.enabled) await addToIndex(kv, uid);
  else await removeFromIndex(kv, uid);
  return { ok: true, settings: next };
}

/**
 * Server-initiated change (auth failure, disconnect). Skips the revision check
 * because no page is involved; the UI always re-reads settings before writing.
 */
export async function forceSettings(kv, uid, patch) {
  const current = await getSettings(kv, uid);
  const merged = normalizeSettings({ ...current, ...patch });
  const next = { ...merged, revision: newRevision(), updated_at: new Date().toISOString() };
  await putJson(kv, K.settings(uid), next);
  if (next.enabled) await addToIndex(kv, uid);
  else await removeFromIndex(kv, uid);
  return next;
}

export async function getConnection(kv, uid) {
  return getJson(kv, K.conn(uid), null);
}

export async function saveConnection(kv, uid, conn) {
  await putJson(kv, K.conn(uid), conn);
  await addToUsers(kv, uid);
  return conn;
}

export async function dropConnection(kv, uid) {
  await kv.delete(K.conn(uid));
  await removeFromIndex(kv, uid);
}

export async function getLibrary(kv, uid) {
  const list = await getJson(kv, K.library(uid), []);
  return Array.isArray(list) ? list : [];
}

export async function addToLibrary(kv, uid, item) {
  const list = await getLibrary(kv, uid);
  const entry = {
    id: crypto.randomUUID(),
    blob_key: String(item.blob_key || item.r2_key || ""),
    title: String(item.title || "ريلز قرآن").slice(0, 100),
    caption: String(item.caption || "").slice(0, 4000),
    hashtags: String(item.hashtags || "").slice(0, 500),
    bytes: Number(item.bytes) || 0,
    mime: item.mime === "video/webm" ? "video/webm" : "video/mp4",
    duration_s: Number(item.duration_s) || 0,
    added_at: new Date().toISOString(),
    used_at: null,
  };
  if (!entry.blob_key) throw new Error("blob_key مطلوب");
  const next = [entry, ...list].slice(0, MAX_LIBRARY);
  await putJson(kv, K.library(uid), next);
  await addToUsers(kv, uid);
  return entry;
}

/** مفتاح الفيديو في التخزين (بندعم السجلات القديمة اللي كانت r2_key). */
export function blobKeyOf(video) {
  return String((video && (video.blob_key || video.r2_key)) || "");
}

/** Next unused video, oldest first, so the queue drains in the order it was filled. */
export function pickNextVideo(list) {
  const unused = (list || []).filter(v => !v.used_at);
  return unused.length ? unused[unused.length - 1] : null;
}

export async function markVideoUsed(kv, uid, videoId, usedAt = new Date().toISOString(), meta = {}) {
  const list = await getLibrary(kv, uid);
  const next = list.map(v => (v.id === videoId
    ? { ...v, used_at: usedAt, yt_id: meta.yt_id ?? v.yt_id ?? null, url: meta.url ?? v.url ?? null }
    : v));
  await putJson(kv, K.library(uid), next);
  return next;
}

/**
 * Slot state for one local day, kept in a single KV value so a cron run costs two
 * reads per user (today and yesterday) instead of one read per slot.
 * Shape: { "08": { state, ... }, "16": {...} }
 */
export async function getDaySlots(kv, uid, day) {
  const map = await getJson(kv, K.slot(uid, day), {});
  return map && typeof map === "object" ? map : {};
}

export async function getSlot(kv, uid, slotKey) {
  const [day, hour] = String(slotKey).split("T");
  const map = await getDaySlots(kv, uid, day);
  return map[hour] || null;
}

export async function putSlot(kv, uid, slotKey, record) {
  const [day, hour] = String(slotKey).split("T");
  const map = await getDaySlots(kv, uid, day);
  map[hour] = { ...record, slot: slotKey, updated_at: new Date().toISOString() };
  await putJson(kv, K.slot(uid, day), map);
  await addToUsers(kv, uid); // so the retention sweep can find this user's slot logs

  return map[hour];
}

export async function notify(kv, uid, entry) {
  const list = await getJson(kv, K.notif(uid), []);
  const next = [{ at: new Date().toISOString(), ...entry }, ...(Array.isArray(list) ? list : [])].slice(0, MAX_NOTIFICATIONS);
  await putJson(kv, K.notif(uid), next);
  return next;
}

export async function getNotifications(kv, uid) {
  const list = await getJson(kv, K.notif(uid), []);
  return Array.isArray(list) ? list : [];
}

/**
 * Deletes everything we hold for one user: R2 objects, library, slot logs,
 * notifications, connection and settings. Used by the self-serve "delete my data"
 * button, so the promise on the privacy page has a real path behind it.
 */
export async function purgeUser(env, uid) {
  const kv = env.KV;
  const library = await getLibrary(kv, uid);
  let objects = 0;
  const store = blobs(env);
  for (const v of library) {
    const key = blobKeyOf(v);
    if (!key) continue;
    try { await store.delete(key); objects++; } catch { /* already gone */ }
  }
  const slotKeys = await listKeys(kv, `ap:slots:${uid}:`);
  for (const k of slotKeys) await kv.delete(k);
  for (const k of await listKeys(kv, `${LOCK_PREFIX}${uid}/`)) await kv.delete(k); // أقفال النسخة القديمة
  if (env.DB) {
    try {
      await ensureClaimTable(env.DB);
      await env.DB.prepare("DELETE FROM slot_claims WHERE uid = ?").bind(uid).run();
    } catch { /* الجدول ممكن مايكونش موجود */ }
  }
  await kv.delete(K.library(uid));
  await kv.delete(K.notif(uid));
  await kv.delete(K.conn(uid));
  await kv.delete(K.settings(uid));
  await removeFromIndex(kv, uid);
  await removeFromUsers(kv, uid);
  return { videos: library.length, objects, slotDays: slotKeys.length };
}

/**
 * الاحتفاظ: البلوب ماله لازمة بعد الرفع، فبيتمسح فورًا (هنا بنعوّض لو المسح الفوري
 * فشل)، والفيديوهات اللي لسه ما اترفعتش أو فشلت بتتمسح بعد **٧ أيام**.
 * سجلات النشر القديمة (١٢ شهر) زي ما هي. آمن إنه يتكرر.
 */
export async function retentionSweep(env, now = new Date(), { pendingTtlDays = 7, logTtlDays = 365 } = {}) {
  const kv = env.KV;
  const store = blobs(env);
  const out = { users: 0, objects: 0, slotDays: 0, dropped: 0 };
  const pendingCutoff = now.getTime() - pendingTtlDays * 86400000;
  const logCutoff = new Date(now.getTime() - logTtlDays * 86400000).toISOString().slice(0, 10);
  for (const uid of await listUsers(kv)) {
    out.users++;
    const library = await getLibrary(kv, uid);
    const kept = [];
    let changed = false;
    for (const v of library) {
      const key = blobKeyOf(v);
      if (v.used_at) {
        // اترفع على يوتيوب: الملف نفسه مالوش لازمة، بنمسحه لو لسه موجود
        if (key) {
          try { await store.delete(key); out.objects++; } catch { /* already gone */ }
        }
        kept.push(v);
        continue;
      }
      if (Date.parse(v.added_at || 0) < pendingCutoff) {
        if (key) {
          try { await store.delete(key); out.objects++; } catch { /* already gone */ }
        }
        changed = true;
        out.dropped++;
        continue;
      }
      kept.push(v);
    }
    if (changed) await putJson(kv, K.library(uid), kept);
    for (const key of await listKeys(kv, `ap:slots:${uid}:`)) {
      const day = key.slice(`ap:slots:${uid}:`.length);
      if (day < logCutoff) { await kv.delete(key); out.slotDays++; }
    }
  }
  return out;
}

/**
 * حجز السلوت قبل الرفع — ذرّي على D1.
 *
 * `INSERT … ON CONFLICT(uid, slot) DO UPDATE … WHERE slot_claims.at < ?` جملة واحدة:
 * D1 بترجّع `meta.changes === 1` لو الصف اتكتب (جديد أو استرجاع قفل قديم)،
 * و`0` لو القفل قائم وحد تاني شايله. يعني كورنين في نفس اللحظة: واحد بس بيرفع.
 * https://developers.cloudflare.com/d1/
 */
export const LEASE_TTL_MS = 30 * 60 * 1000;

export const CLAIM_SCHEMA = `CREATE TABLE IF NOT EXISTS slot_claims (
  uid TEXT NOT NULL,
  slot TEXT NOT NULL,
  token TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (uid, slot)
)`;

/* CREATE TABLE IF NOT EXISTS آمنة ومتكررة، وبنشغّلها قبل كل حجز بدل ما نخزّن حالة
 * في الـisolate (الحالة المخزّنة كانت بتخلي السلوك يعتمد على مين شغّل الأول). */
async function ensureClaimTable(db) {
  await db.prepare(CLAIM_SCHEMA).run();
}

export async function claimSlot(env, uid, slotKey, { nowMs = Date.now() } = {}) {
  const db = env && env.DB;
  if (!db) return { claimed: false, reason: "no_db" };
  await ensureClaimTable(db);
  const token = crypto.randomUUID();
  const at = new Date(nowMs).toISOString();
  const staleBefore = new Date(nowMs - LEASE_TTL_MS).toISOString();
  const res = await db.prepare(
    `INSERT INTO slot_claims (uid, slot, token, at) VALUES (?, ?, ?, ?)
     ON CONFLICT(uid, slot) DO UPDATE SET token = excluded.token, at = excluded.at
     WHERE slot_claims.at < ?`,
  ).bind(uid, slotKey, token, at, staleBefore).run();
  const changed = Number(res && res.meta && res.meta.changes) || 0;
  if (!changed) return { claimed: false, reason: "held" };
  return { claimed: true, token };
}

/** بيفكّ القفل بتاعنا بس (لو التوكن اتغيّر يبقى مش بتاعنا). */
export async function releaseSlotClaim(env, uid, slotKey, token) {
  const db = env && env.DB;
  if (!db) return;
  await ensureClaimTable(db);
  if (token) {
    await db.prepare("DELETE FROM slot_claims WHERE uid = ? AND slot = ? AND token = ?").bind(uid, slotKey, token).run();
  } else {
    await db.prepare("DELETE FROM slot_claims WHERE uid = ? AND slot = ?").bind(uid, slotKey).run();
  }
}
