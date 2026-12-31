// Which attendance row the top bar should show. A night shift (e.g. 18:00 to 03:00) stays on the day it
// started, so after midnight the previous day's row must still be reachable for check-out.
// No imports on purpose: scripts/attendance-shift.test.cjs runs this file directly.

/** A shift left open longer than this is treated as a forgotten check-out, not a running shift. */
export const MAX_SHIFT_HOURS = 16;
/** After an overnight check-out, keep showing it this long (instead of asking to check in again). */
export const RECENT_CHECKOUT_HOURS = 6;

type ShiftRow = { work_date: string; check_in_at: string; check_out_at: string | null };

/** `rows` are this person's rows for yesterday and today; `today` is the browser's YYYY-MM-DD. */
export function pickShiftRow<T extends ShiftRow>(rows: T[], today: string, now = Date.now()): T | null {
  const current = rows.find((r) => r.work_date === today);
  if (current) return current;
  const hoursSince = (iso: string) => (now - Date.parse(iso)) / 3600000;
  return (
    rows.find((r) =>
      r.check_out_at
        ? hoursSince(r.check_out_at) < RECENT_CHECKOUT_HOURS && Date.parse(r.check_out_at) > Date.parse(today + "T00:00:00")
        : hoursSince(r.check_in_at) < MAX_SHIFT_HOURS,
    ) ?? null
  );
}
