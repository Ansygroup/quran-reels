/**
 * Autopilot slot scheduling.
 *
 * 2 or 3 uploads per day, exactly 8 hours apart, anchored on a start hour in the
 * user's own timezone. Pure functions only: no KV, no network, no clock reads.
 *
 * Slot hours for per_day=3, start_hour=8  ->  08:00, 16:00, 00:00 (next day)
 * Slot hours for per_day=2, start_hour=8  ->  08:00, 16:00
 */

export const SLOT_GAP_HOURS = 8;
export const SLOT_COUNTS = [2, 3];
export const DEFAULT_SETTINGS = { enabled: false, per_day: 3, start_hour: 8, tz: "Africa/Cairo" };

/** Grace window: a slot older than this is skipped instead of published late. */
export const SLOT_GRACE_MS = 2 * 60 * 60 * 1000;

export function isTimeZone(tz) {
  if (typeof tz !== "string" || !tz) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

export function normalizeSettings(input = {}) {
  const perDay = SLOT_COUNTS.includes(Number(input.per_day)) ? Number(input.per_day) : DEFAULT_SETTINGS.per_day;
  const rawHour = Number(input.start_hour);
  const startHour = Number.isInteger(rawHour) ? ((rawHour % 24) + 24) % 24 : DEFAULT_SETTINGS.start_hour;
  return {
    enabled: input.enabled === true,
    per_day: perDay,
    start_hour: startHour,
    tz: isTimeZone(input.tz) ? input.tz : DEFAULT_SETTINGS.tz,
  };
}

export function slotHours(perDay, startHour) {
  const count = SLOT_COUNTS.includes(Number(perDay)) ? Number(perDay) : DEFAULT_SETTINGS.per_day;
  return Array.from({ length: count }, (_, i) => (startHour + i * SLOT_GAP_HOURS) % 24);
}

/** Wall-clock parts of an instant in a timezone. */
export function zonedParts(date, tz) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hour12: false,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map(x => [x.type, x.value]));
  return {
    year: Number(p.year), month: Number(p.month), day: Number(p.day),
    hour: Number(p.hour) % 24, minute: Number(p.minute), second: Number(p.second),
  };
}

function offsetMs(instant, tz) {
  const p = zonedParts(instant, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * UTC instant for a wall-clock time in a timezone. Two passes settle the offset;
 * on a DST transition the earlier offset wins, which shifts one slot by an hour
 * on two days a year instead of dropping it.
 */
export function zonedToUtc(year, month, day, hour, tz) {
  const target = Date.UTC(year, month - 1, day, hour, 0, 0);
  let guess = target;
  for (let i = 0; i < 2; i++) guess = target - offsetMs(new Date(guess), tz);
  return new Date(guess);
}

export function dayKey(year, month, day) {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function localDayKey(date, tz) {
  const p = zonedParts(date, tz);
  return dayKey(p.year, p.month, p.day);
}

/** Shift a yyyy-mm-dd key by whole days (calendar arithmetic, no timezone math). */
export function shiftDay(dayIso, days) {
  const [y, m, d] = dayIso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() + days);
  return dayKey(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** All slots of one local day, in order, with their UTC instants. */
export function daySlots(dayIso, settings) {
  const s = normalizeSettings(settings);
  const [y, m, d] = dayIso.split("-").map(Number);
  return slotHours(s.per_day, s.start_hour).map(hour => ({
    key: `${dayIso}T${String(hour).padStart(2, "0")}`,
    day: dayIso,
    hour,
    at: zonedToUtc(y, m, d, hour, s.tz),
  }));
}

/**
 * The slot the worker should act on right now.
 *
 * Looks at today and yesterday (a 00:00 slot belongs to the previous local day),
 * ignores slots already processed, ignores slots older than the grace window, and
 * returns the most recent eligible one.
 */
export function dueSlot(settings, now, processed = new Set(), graceMs = SLOT_GRACE_MS) {
  const s = normalizeSettings(settings);
  const today = localDayKey(now, s.tz);
  const candidates = [
    ...daySlots(shiftDay(today, -1), s),
    ...daySlots(today, s),
  ].sort((a, b) => a.at - b.at);
  let pick = null;
  for (const slot of candidates) {
    if (processed.has(slot.key)) continue;
    const age = now.getTime() - slot.at.getTime();
    if (age < 0) continue;
    if (age > graceMs) continue;
    pick = slot;
  }
  return pick;
}

/**
 * Slots whose grace window has fully passed, so they can no longer be uploaded.
 *
 * The cron uses this to mark them skipped and tell the user, instead of letting a
 * slot disappear with no explanation. Same 2-hour window as `dueSlot`.
 */
export function missedSlots(settings, now, graceMs = SLOT_GRACE_MS) {
  const s = normalizeSettings(settings);
  const today = localDayKey(now, s.tz);
  return [
    ...daySlots(shiftDay(today, -1), s),
    ...daySlots(today, s),
  ]
    .filter(slot => now.getTime() - slot.at.getTime() > graceMs)
    .sort((a, b) => a.at - b.at);
}

/** Next slot after `now`, used for the "next upload" line in the UI. */
export function nextSlot(settings, now) {
  const s = normalizeSettings(settings);
  const today = localDayKey(now, s.tz);
  const candidates = [
    ...daySlots(today, s),
    ...daySlots(shiftDay(today, 1), s),
  ].sort((a, b) => a.at - b.at);
  return candidates.find(slot => slot.at.getTime() > now.getTime()) || null;
}
