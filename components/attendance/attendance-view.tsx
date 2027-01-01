"use client";
// Attendance page.
// Team member / project leader / operations lead: own history (last 30 days) + own login log.
// Admin: everyone for a chosen day (status, mode, in/out, hours, last login, daily report, blockers)
// + login log + CSV export for a date range. Matches can_see_attendance() (20261231b).
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { mergeAttendance, type OfficeDay } from "@/lib/attendance-merge";
import { hours, localDay, modeLabel, time, type AttendanceRow, type LoginEvent } from "@/lib/attendance";
import type { Role, User } from "@/lib/types";
import { MyAttendanceTable } from "./my-attendance-table";
import { OfficeAttendanceView } from "./office-attendance-view";

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return localDay(d);
};

// Admin has two tabs: "Portal check-ins" and "Office attendance" (read-only machine records).
// Everyone else has one view that merges both into one row per day (Danish, 1 Jan 2027).
export function AttendanceView({ role, profileId, people }: { role: Role; profileId: string; people: User[] }) {
  const [tab, setTab] = useState<"portal" | "office">("portal");
  const admin = role === "Admin";
  const tabBtn = (key: "portal" | "office", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === key}
      onClick={() => setTab(key)}
      className={`rounded-full px-4 py-1.5 text-xs font-bold ${tab === key ? "bg-primary text-on-strong" : "border border-border hover:bg-hover"}`}
    >
      {label}
    </button>
  );
  return (
    <section className="flex flex-col gap-4 text-foreground">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-bold">Attendance</h1>
        {admin && (
          <div className="flex gap-2" role="tablist" aria-label="Attendance views">
            {tabBtn("portal", "Portal check-ins")}
            {tabBtn("office", "Office attendance")}
          </div>
        )}
      </div>
      {!admin || tab === "portal" ? (
        <PortalCheckins role={role} profileId={profileId} people={people} />
      ) : (
        <OfficeAttendanceView role={role} profileId={profileId} people={people} />
      )}
    </section>
  );
}

function PortalCheckins({ role, profileId, people }: { role: Role; profileId: string; people: User[] }) {
  const manager = role === "Admin"; // cross-staff reporting is admin-only
  const [date, setDate] = useState(localDay());
  const [from, setFrom] = useState(day(-29));
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [logins, setLogins] = useState<LoginEvent[]>([]);
  const [office, setOffice] = useState<OfficeDay[]>([]);
  const [officeError, setOfficeError] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string>("");

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const start = manager ? (from < date ? from : date) : day(-29);
    let q = supabase.from("attendance").select("*").gte("work_date", start).lte("work_date", manager ? date : localDay()).order("work_date", { ascending: false });
    if (!manager) q = q.eq("user_id", profileId);
    const a = await q.limit(3000);
    let l = supabase.from("login_events").select("*").gte("at", new Date(Date.now() - 30 * 86400000).toISOString()).order("at", { ascending: false });
    if (!manager) l = l.eq("user_id", profileId);
    const b = await l.limit(2000);
    if (!manager) {
      const o = await supabase
        .from("office_attendance")
        .select("work_date,status,work_location,check_in_at,check_out_at,late_minutes,total_work_minutes")
        .eq("user_id", profileId)
        .gte("work_date", day(-29));
      setOfficeError(Boolean(o.error));
      setOffice(o.error ? [] : (o.data as OfficeDay[]));
    }
    setLoading(false);
    if (a.error) return setError("Attendance is not set up yet – run the 20261228b_attendance.sql migration.");
    setError("");
    setRows(a.data as AttendanceRow[]);
    setLogins(b.error ? [] : (b.data as LoginEvent[]));
  }, [manager, from, date, profileId]);
  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const name = (id: string) => people.find((u) => u.id === id)?.name ?? "Unknown";
  const staff = useMemo(() => people.filter((u) => u.active !== false && u.id !== undefined), [people]);
  const today = rows.filter((r) => r.work_date === date);
  const lastLogin = (uid: string) => logins.find((e) => e.user_id === uid);

  function exportCsv() {
    const head = ["Date", "Name", "Mode", "Check in", "Check out", "Hours", "Done today", "Blockers", "Plan tomorrow", "Timezone", "Device"];
    const lines = rows
      .filter((r) => r.work_date >= from && r.work_date <= date)
      .map((r) => [r.work_date, name(r.user_id), modeLabel[r.mode], time(r.check_in_at), time(r.check_out_at), hours(r)?.toFixed(1) ?? "", r.done_today ?? "", r.blockers ?? "", r.plan_tomorrow ?? "", r.timezone ?? "", r.device ?? ""]);
    const csv = [head, ...lines].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `attendance_${from}_to_${date}.csv`;
    a.click();
  }

  const card = "rounded-2xl border border-border bg-card p-4";
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm text-muted-foreground">
          {manager
            ? "Who checked in, from where, hours, daily reports, blockers and portal logins."
            : "Your attendance and daily reports (last 30 days). Office machine times are used when available, otherwise your portal check-in."}
        </p>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}

      {manager && (
        <div className={card}>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-semibold">
              Day
              <input type="date" className="mt-1 block rounded-lg border border-border bg-card px-2 py-1 text-xs" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <button type="button" className="rounded-full border border-border px-3 py-1 text-xs font-semibold hover:bg-hover" onClick={() => setDate(day(0))}>Today</button>
            <button type="button" className="rounded-full border border-border px-3 py-1 text-xs font-semibold hover:bg-hover" onClick={() => setDate(day(-1))}>Yesterday</button>
            <span className="ml-auto text-xs text-muted-foreground">
              {today.length} of {staff.length} checked in · {today.filter((r) => r.check_out_at).length} reports · {today.filter((r) => r.blockers).length} blockers
            </span>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="py-2">Name</th><th>Status</th><th>From</th><th>In</th><th>Out</th><th>Hours</th><th>Last login</th><th>Report</th>
                </tr>
              </thead>
              <tbody>
                {staff.map((u) => {
                  const r = today.find((x) => x.user_id === u.id);
                  const l = lastLogin(u.id);
                  const h = r ? hours(r) : null;
                  return (
                    <tr key={u.id} className="border-t border-border align-top">
                      <td className="py-2 font-semibold">{u.name}</td>
                      <td>
                        {!r ? <span className="text-red-500">Not checked in</span> : r.check_out_at ? <span className="text-muted-foreground">Checked out</span> : <span className="text-emerald-500">Working</span>}
                      </td>
                      <td>{r ? modeLabel[r.mode] : "—"}</td>
                      <td>{time(r?.check_in_at)}</td>
                      <td>{time(r?.check_out_at)}</td>
                      <td>{h !== null ? h.toFixed(1) + " h" : "—"}</td>
                      <td title={l ? `${l.device ?? ""} ${l.timezone ?? ""}` : ""}>
                        {l ? new Date(l.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"}
                      </td>
                      <td>
                        {r?.done_today ? (
                          <button type="button" className="text-left text-primary hover:underline" onClick={() => setOpen(open === r.id ? "" : r.id)}>
                            {r.blockers ? "⚠ " : ""}{open === r.id ? "Hide" : "View"}
                          </button>
                        ) : "—"}
                        {r && open === r.id && (
                          <div className="mt-2 flex max-w-md flex-col gap-1 whitespace-pre-wrap">
                            <span><b>Done:</b> {r.done_today}</span>
                            {r.blockers && <span className="text-amber-600"><b>Blocker:</b> {r.blockers}</span>}
                            {r.plan_tomorrow && <span><b>Tomorrow:</b> {r.plan_tomorrow}</span>}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {manager && (
        <div className={card}>
          <h2 className="text-sm font-bold">Export</h2>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <label className="text-xs font-semibold">
              From
              <input type="date" className="mt-1 block rounded-lg border border-border bg-card px-2 py-1 text-xs" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <span className="text-xs text-muted-foreground">to {date}</span>
            <button type="button" onClick={exportCsv} className="rounded-full bg-primary px-4 py-1.5 text-xs font-bold text-on-strong hover:bg-primary-hover">
              Download CSV (Excel)
            </button>
          </div>
        </div>
      )}

      {!manager && (
        <div className={card}>
          <h2 className="text-sm font-bold">My last 30 days</h2>
          {officeError && <p className="mt-1 text-xs text-amber-600" role="alert">Office machine records could not be loaded; showing portal check-ins only.</p>}
          <MyAttendanceTable days={mergeAttendance(office, rows)} loading={loading} />
        </div>
      )}

      <div className={card}>
        <h2 className="text-sm font-bold">Portal logins (last 30 days)</h2>
        <div className="mt-2 max-h-80 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[11px] uppercase text-muted-foreground"><tr><th className="py-2">Time</th>{manager && <th>Name</th>}<th>Device</th><th>Timezone</th></tr></thead>
            <tbody>
              {logins.slice(0, 300).map((e) => (
                <tr key={e.id} className="border-t border-border">
                  <td className="py-1.5">{new Date(e.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                  {manager && <td>{name(e.user_id)}</td>}
                  <td>{e.device ?? "—"}</td><td>{e.timezone ?? "—"}</td>
                </tr>
              ))}
              {!logins.length && !loading && <tr><td colSpan={4} className="py-3 text-muted-foreground">No logins recorded yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
