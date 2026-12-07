/**
 * YouTube Data API upload budget.
 *
 * Source of the numbers: https://developers.google.com/youtube/data/reference/rest/v3/videos/insert
 * "A call to this method uses the dedicated Video Uploads quota bucket (1 unit per
 * call, with default limits of 100 uploads per day and 100 per minute per project)."
 * The daily bucket resets at midnight Pacific Time, so the counter is keyed by the
 * Pacific calendar day, not the user's day.
 *
 * KV has no compare-and-swap. One cron invocation is the writer, and the counter is
 * incremented before the upload and released when the upload never reached YouTube,
 * so a crash can only over-count (which defers uploads) and never over-upload.
 */

export const DAILY_UPLOAD_CAP = 100;
export const SAFETY_MARGIN = 5; // headroom for a manual retry from the dashboard

export function quotaDayKey(now) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

function key(now) {
  return `ap:quota:${quotaDayKey(now)}`;
}

export async function readUsage(kv, now) {
  const raw = await kv.get(key(now));
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export async function reserveUpload(kv, now, cap = DAILY_UPLOAD_CAP) {
  const used = await readUsage(kv, now);
  const ceiling = Math.max(0, cap - SAFETY_MARGIN);
  if (used >= ceiling) return { ok: false, used, cap, ceiling };
  const next = used + 1;
  await kv.put(key(now), String(next), { expirationTtl: 60 * 60 * 48 });
  return { ok: true, used: next, cap, ceiling };
}

export async function releaseUpload(kv, now) {
  const used = await readUsage(kv, now);
  if (used <= 0) return 0;
  const next = used - 1;
  await kv.put(key(now), String(next), { expirationTtl: 60 * 60 * 48 });
  return next;
}
