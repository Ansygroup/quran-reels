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
  await putJson(kv, K.library(uid), next);
  await addToUsers(kv, uid);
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
  for (const v of library) {
    if (!v.r2_key) continue;
    try { await env.VIDEOS.delete(v.r2_key); objects++; } catch { /* object may be gone */ }
  }
  const slotKeys = await listKeys(kv, `ap:slots:${uid}:`);
  for (const k of slotKeys) await kv.delete(k);
  try {
    const locks = await env.VIDEOS.list({ prefix: `locks/${uid}/` });
    for (const o of locks.objects || []) await env.VIDEOS.delete(o.key);
  } catch { /* bucket may not support list in tests */ }
  await kv.delete(K.library(uid));
  await kv.delete(K.notif(uid));
  await kv.delete(K.conn(uid));
  await kv.delete(K.settings(uid));
  await removeFromIndex(kv, uid);
  await removeFromUsers(kv, uid);
  return { videos: library.length, objects, slotDays: slotKeys.length };
}

/**
 * Enforces the retention the privacy page states: library videos are removed from
 * storage 30 days after they were published, and slot logs older than 12 months are
 * deleted. Safe to run repeatedly.
 */
export async function retentionSweep(env, now = new Date(), { videoTtlDays = 30, logTtlDays = 365 } = {}) {
  const kv = env.KV;
  const out = { users: 0, objects: 0, slotDays: 0 };
  const cutoff = now.getTime() - videoTtlDays * 86400000;
  const logCutoff = new Date(now.getTime() - logTtlDays * 86400000).toISOString().slice(0, 10);
  for (const uid of await listUsers(kv)) {
    out.users++;
    const library = await getLibrary(kv, uid);
    const kept = [];
    let changed = false;
    for (const v of library) {
      if (v.used_at && Date.parse(v.used_at) < cutoff) {
        try { await env.VIDEOS.delete(v.r2_key); out.objects++; } catch { /* ignore */ }
        changed = true;
      } else kept.push(v);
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
 * Atomic create-once claim for one slot, backed by an R2 conditional put.
 *
 * Cloudflare documents that competing conditional writes to the same key are
 * serialized and that If-None-Match: * is safe for create-once semantics:
 * https://developers.cloudflare.com/r2/reference/consistency/ (Conditional writes)
 * The Workers API returns null when the precondition fails.
 *
 * This is what makes two cron invocations running at the same instant safe: only
 * one of them can hold the claim for a slot, so only one uploads.
 */
export async function claimSlot(env, uid, slotKey) {
  if (!env.VIDEOS) return { claimed: false, reason: "no_store" };
  const key = `locks/${uid}/${slotKey}.json`;
  const out = await env.VIDEOS.put(
    key,
    JSON.stringify({ uid, slot: slotKey, at: new Date().toISOString() }),
    { onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/json" } },
  );
  return out ? { claimed: true, key } : { claimed: false, reason: "held" };
}

/** Releases a claim only when the upload provably never started. */
export async function releaseSlotClaim(env, uid, slotKey) {
  if (!env.VIDEOS) return;
  try { await env.VIDEOS.delete(`locks/${uid}/${slotKey}.json`); } catch { /* already gone */ }
}
