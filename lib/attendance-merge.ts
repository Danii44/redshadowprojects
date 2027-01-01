// One row per day for a person's own attendance: office machine records + portal check-ins.
// Display only: nothing is written back, and payroll never reads this.
// No imports on purpose: scripts/attendance-merge.test.cjs runs this file directly.

export type OfficeDay = {
  work_date: string;
  status: "present" | "late" | "absent" | "half_day" | "weekend" | "leave" | "holiday";
  work_location: "office" | "home";
  check_in_at: string | null;
  check_out_at: string | null;
  late_minutes: number;
  total_work_minutes: number | null;
};
export type PortalDay = {
  work_date: string;
  mode: "office" | "home" | "field";
  check_in_at: string;
  check_out_at: string | null;
  done_today: string | null;
};
export type MergedDay = {
  date: string;
  status: OfficeDay["status"];
  where: "office" | "home" | "field" | null;
  inAt: string | null;
  outAt: string | null;
  minutes: number | null;
  lateMinutes: number;
  source: "machine" | "portal" | "both";
  note: string | null;
  report: string | null;
};

const between = (from: string | null, to: string | null) => {
  if (!from || !to) return null;
  const min = Math.round((Date.parse(to) - Date.parse(from)) / 60000);
  return Number.isFinite(min) && min >= 0 ? min : null;
};

/**
 * The machine wins whenever it saw the person (it has a check-in time). Otherwise the portal
 * check-in is used, which covers home, field and days the machine has not sent yet.
 */
function mergeDay(date: string, office?: OfficeDay, portal?: PortalDay): MergedDay {
  const report = portal?.done_today ?? null;
  if (office?.check_in_at) {
    // The machine sends twice a day, so a portal check-out can be newer than the machine row.
    const portalOut = !office.check_out_at && between(office.check_in_at, portal?.check_out_at ?? null) !== null ? portal!.check_out_at : null;
    const outAt = office.check_out_at ?? portalOut;
    return {
      date, report, status: office.status, where: office.work_location, inAt: office.check_in_at, outAt,
      minutes: portalOut ? between(office.check_in_at, portalOut) : office.total_work_minutes ?? between(office.check_in_at, outAt),
      lateMinutes: office.late_minutes, source: portalOut ? "both" : "machine", note: null,
    };
  }
  if (portal) {
    const note = !office ? null : office.status === "absent" && portal.mode !== "office" ? null : `Office record: ${office.status.replace("_", " ")}`;
    return {
      date, report, status: "present", where: portal.mode, inAt: portal.check_in_at, outAt: portal.check_out_at,
      minutes: between(portal.check_in_at, portal.check_out_at), lateMinutes: 0, source: "portal", note,
    };
  }
  const o = office!;
  return {
    date, report, status: o.status, where: null, inAt: null, outAt: o.check_out_at,
    minutes: o.total_work_minutes, lateMinutes: o.late_minutes, source: "machine", note: null,
  };
}

/** Newest day first. Both inputs must already be limited to one person. */
export function mergeAttendance(office: OfficeDay[], portal: PortalDay[]): MergedDay[] {
  const o = new Map(office.map((r) => [r.work_date, r]));
  const p = new Map(portal.map((r) => [r.work_date, r]));
  return [...new Set([...o.keys(), ...p.keys()])].sort().reverse().map((d) => mergeDay(d, o.get(d), p.get(d)));
}
