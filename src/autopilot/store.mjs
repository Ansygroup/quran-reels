/**
 * KV-backed state for the autopilot.
 *
 * Everything a user owns lives under a per-user key; the only global keys are the
 * enabled-user index and the daily upload counter. Values are JSON, written whole,
 * because KV has no partial update.
 */

import { normalizeSettings } from "./schedule.mjs";

export const K = {
  index: "ap:index",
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

export async function getSettings(kv, uid) {
  const stored = await getJson(kv, K.settings, null);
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
  await putJson(kv, K.settings, next);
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
  await putJson(kv, K.settings, next);
  if (next.enabled) await addToIndex(kv, uid);
  else await removeFromIndex(kv, uid);
  return next;
}

export async function getConnection(kv, uid) {
  return getJson(kv, K.conn, null);
}

export async function saveConnection(kv, uid, conn) {
  await putJson(kv, K.conn, conn);
  return conn;
}

export async function dropConnection(kv, uid) {
  await kv.delete(K.conn(uid));
  await removeFromIndex(kv, uid);
}

export async function getLibrary(kv, uid) {
  const list = await getJson(kv, K.library, []);
  return Array.isArray(list) ? list : [];
}

export async function addToLibrary(kv, uid, item) {
  const list = await getLibrary(kv, uid);
  const entry = {
    id: crypto.randomUUID(),
    r2_key: String(item.r2_key || ""),
    title: String(item.title || "ريلز قرآن").slice(0, 100),
    caption: String(item.caption || "").slice(0, 4000),
    hashtags: String(item.hashtags || "").slice(0, 500),
    bytes: Number(item.bytes) || 0,
    mime: item.mime === "video/webm" ? "video/webm" : "video/mp4",
    duration_s: Number(item.duration_s) || 0,
    added_at: new Date().toISOString(),
    used_at: null,
  };
  if (!entry.r2_key) throw new Error("r2_key مطلوب");
  const next = [entry, ...list].slice(0, MAX_LIBRARY);
  await putJson(kv, K.library, next);
  return entry;
}

/** Next unused video, oldest first, so the queue drains in the order it was filled. */
export function pickNextVideo(list) {
  const unused = (list || []).filter(v => !v.used_at);
  return unused.length ? unused[unused.length - 1] : null;
}

export async function markVideoUsed(kv, uid, videoId, usedAt = new Date().toISOString()) {
  const list = await getLibrary(kv, uid);
  const next = list.map(v => (v.id === videoId ? { ...v, used_at: usedAt } : v));
  await putJson(kv, K.library, next);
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
  return map[hour];
}

export async function notify(kv, uid, entry) {
  const list = await getJson(kv, K.notif, []);
  const next = [{ at: new Date().toISOString(), ...entry }, ...(Array.isArray(list) ? list : [])].slice(0, MAX_NOTIFICATIONS);
  await putJson(kv, K.notif, next);
  return next;
}

export async function getNotifications(kv, uid) {
  const list = await getJson(kv, K.notif, []);
  return Array.isArray(list) ? list : [];
}
