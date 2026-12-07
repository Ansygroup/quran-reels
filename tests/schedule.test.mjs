import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeSettings, slotHours, zonedToUtc, localDayKey, daySlots,
  dueSlot, nextSlot, shiftDay, SLOT_GAP_HOURS,
} from "../src/autopilot/schedule.mjs";

test("3 per day are exactly 8 hours apart and wrap past midnight", () => {
  assert.deepEqual(slotHours(3, 8), [8, 16, 0]);
  assert.equal(SLOT_GAP_HOURS, 8);
  assert.deepEqual(slotHours(2, 8), [8, 16]);
});

test("settings are normalized instead of trusted", () => {
  assert.deepEqual(normalizeSettings({ per_day: 5, start_hour: 30, tz: "Mars/Olympus" }),
    { enabled: false, per_day: 3, start_hour: 6, tz: "Africa/Cairo" });
  assert.equal(normalizeSettings({ per_day: 2, start_hour: 7 }).per_day, 2);
});

test("Cairo wall clock maps to the right UTC instant in winter and summer", () => {
  // Egypt: UTC+2 in January, UTC+3 under DST in July.
  assert.equal(zonedToUtc(2026, 1, 15, 8, "Africa/Cairo").toISOString(), "2026-01-15T06:00:00.000Z");
  assert.equal(zonedToUtc(2026, 7, 15, 8, "Africa/Cairo").toISOString(), "2026-07-15T05:00:00.000Z");
});

test("the 00:00 slot belongs to the day it starts", () => {
  const slots = daySlots("2026-12-07", { per_day: 3, start_hour: 8, tz: "Africa/Cairo" });
  assert.deepEqual(slots.map(s => s.key), ["2026-12-07T08", "2026-12-07T16", "2026-12-07T00"]);
  // 00:00 Cairo on Dec 7 is 22:00 UTC on Dec 6
  assert.equal(slots[2].at.toISOString(), "2026-12-06T22:00:00.000Z");
});

test("dueSlot picks the slot that just passed and ignores handled ones", () => {
  const settings = { per_day: 3, start_hour: 8, tz: "Africa/Cairo" };
  const now = new Date("2026-12-07T06:05:00.000Z"); // 08:05 Cairo
  const due = dueSlot(settings, now);
  assert.equal(due.key, "2026-12-07T08");
  assert.equal(dueSlot(settings, now, new Set([due.key])), null);
});

test("a slot older than the grace window is skipped, not published late", () => {
  const settings = { per_day: 3, start_hour: 8, tz: "Africa/Cairo" };
  const now = new Date("2026-12-07T09:30:00.000Z"); // 11:30 Cairo, 08:00 slot is 3.5h old
  assert.equal(dueSlot(settings, now), null);
});

test("midnight slot is found after midnight using yesterday's day", () => {
  const settings = { per_day: 3, start_hour: 8, tz: "Africa/Cairo" };
  const now = new Date("2026-12-06T22:10:00.000Z"); // 00:10 Cairo on Dec 7
  assert.equal(localDayKey(now, settings.tz), "2026-12-07");
  const due = dueSlot(settings, now);
  assert.equal(due.key, "2026-12-07T00");
});

test("nextSlot reports the upcoming slot for the dashboard", () => {
  const settings = { per_day: 3, start_hour: 8, tz: "Africa/Cairo" };
  const now = new Date("2026-12-07T06:05:00.000Z");
  assert.equal(nextSlot(settings, now).key, "2026-12-07T16");
});

test("day shifting crosses month and year boundaries", () => {
  assert.equal(shiftDay("2026-12-31", 1), "2027-01-01");
  assert.equal(shiftDay("2026-03-01", -1), "2026-02-28");
});
