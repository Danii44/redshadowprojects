"use client";
// Office attendance (read-only) – records from the office attendance machine, sent into
// public.office_attendance by the separate Office Manager app (migration 20261231_office_attendance.sql).
// Everyone sees their own rows; admins see everyone (enforced by Row Level Security, not by this page).
// work_date is a plain calendar date: it is never converted through Date/time zones, so a row cannot move day.
// Times (check in / out, last updated) are shown in Asia/Karachi.
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { Role, User } from "@/lib/types";

const TZ = "Asia/Karachi";

type OfficeStatus = "present" | "late" | "absent" | "half_day" | "weekend" | "leave" | "holiday";
type OfficeRow = {
  user_id: string;
  work_date: string; // "YYYY-MM-DD" – plain date, never parsed as a time
  status: OfficeStatus;
  work_location: "office" | "home";
  check_in_at: string | null;
  check_out_at: string | null;
  late_minutes: number;
  total_work_minutes: number | null;
  synced_at: string;
  users?: { name: string | null } | null;
};

const statusLabel: Record<OfficeStatus, string> = {
  present: "Present",
  late: "Late",
  absent: "Absent",
  half_day: "Half day",
  weekend: "Weekend",
  leave: "Leave",
  holiday: "Holiday",
};
const statusTone: Record<OfficeStatus, string> = {
  present: "text-emerald-600",
  late: "text-amber-600",
  absent: "text-red-600",
  half_day: "text-amber-600",
  weekend: "text-muted-foreground",
  leave: "text-sky-600",
  holiday: "text-muted-foreground",
};
const locationLabel = { office: "Office", home: "Home" } as const;

/** Current month in Asia/Karachi as "YYYY-MM". */
function karachiMonth() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${y}-${m}`;
}
/** First day of the month and first day of the next month, as plain "YYYY-MM-DD" strings. */
function monthRange(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { start: `${ym}-01`, end: `${next}-01` };
}
/** "2027-01-04" → "Mon 04 Jan" without any time-zone conversion (pure calendar arithmetic in UTC). */
function dateLabel(d: string) {
  const [y, m, day] = d.split("-").map(Number);
  if (!y || !m || !day) return d;
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "short" }).format(new Date(Date.UTC(y, m - 1, day)));
}
const timeKarachi = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const dateTimeKarachi = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
function workedHours(min: number | null) {
  if (min === null || min === undefined || !Number.isFinite(min)) return "—";
  return `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")} h`;
}

export function OfficeAttendanceView({ role, profileId, people }: { role: Role; profileId: string; people: User[] }) {
  const admin = role === "Admin";
  const [month, setMonth] = useState(karachiMonth());
  const [person, setPerson] = useState("all");
  const [rows, setRows] = useState<OfficeRow[]>([]);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError("");
    const { start, end } = monthRange(month);
    let q = supabase
      .from("office_attendance")
      .select("user_id,work_date,status,work_location,check_in_at,check_out_at,late_minutes,total_work_minutes,synced_at,users(name)")
      .gte("work_date", start)
      .lt("work_date", end)
      .order("work_date", { ascending: false });
    if (!admin) q = q.eq("user_id", profileId);
    else if (person !== "all") q = q.eq("user_id", person);
    const [r, s] = await Promise.all([
      q.limit(5000),
      supabase.from("office_attendance").select("synced_at").order("synced_at", { ascending: false }).limit(1),
    ]);
    setLoading(false);
    if (r.error) {
      setRows([]);
      setError(
        /does not exist|schema cache/i.test(r.error.message)
          ? "Office attendance is not set up yet – run the 20261231_office_attendance.sql migration."
          : `Could not load office attendance: ${r.error.message}`,
      );
      return;
    }
    setRows((r.data ?? []) as unknown as OfficeRow[]);
    setLastSync(!s.error && s.data?.[0] ? (s.data[0] as { synced_at: string }).synced_at : null);
  }, [month, person, admin, profileId]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const nameOf = useCallback(
    (r: OfficeRow) => r.users?.name ?? people.find((u) => u.id === r.user_id)?.name ?? "Unknown",
    [people],
  );
  const personOptions = useMemo(
    () => people.filter((u) => u.active !== false).slice().sort((a, b) => a.name.localeCompare(b.name)),
    [people],
  );
  const sorted = useMemo(
    () =>
      admin
        ? rows.slice().sort((a, b) => (a.work_date === b.work_date ? nameOf(a).localeCompare(nameOf(b)) : a.work_date < b.work_date ? 1 : -1))
        : rows,
    [rows, admin, nameOf],
  );

  const card = "rounded-2xl border border-border bg-card p-4";
  const cols = admin ? 8 : 7;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {admin
          ? "Records from the office attendance machine for everyone. Read-only – times in Pakistan time (Asia/Karachi)."
          : "Your records from the office attendance machine. Read-only – times in Pakistan time (Asia/Karachi)."}
      </p>

      <div className={card}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-semibold">
            Month
            <input
              type="month"
              className="mt-1 block rounded-lg border border-border bg-card px-2 py-1 text-xs"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
            />
          </label>
          <button type="button" className="rounded-full border border-border px-3 py-1 text-xs font-semibold hover:bg-hover" onClick={() => setMonth(karachiMonth())}>
            This month
          </button>
          {admin && (
            <label className="text-xs font-semibold">
              Person
              <select
                className="mt-1 block rounded-lg border border-border bg-card px-2 py-1 text-xs"
                value={person}
                onChange={(e) => setPerson(e.target.value)}
              >
                <option value="all">Everyone</option>
                {personOptions.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </label>
          )}
          <span className="ml-auto text-xs text-muted-foreground">
            Last updated: {lastSync ? dateTimeKarachi(lastSync) : "—"}
          </span>
        </div>

        {error && <p className="mt-3 text-sm text-red-600" role="alert">{error}</p>}

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[11px] uppercase text-muted-foreground">
              <tr>
                <th className="py-2">Date</th>
                {admin && <th>Name</th>}
                <th>Status</th>
                <th>Location</th>
                <th>Check in</th>
                <th>Check out</th>
                <th>Late (min)</th>
                <th>Worked</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr><td colSpan={cols} className="py-3 text-muted-foreground" role="status">Loading office attendance…</td></tr>
              )}
              {!loading && !error && sorted.map((r) => (
                <tr key={`${r.user_id}_${r.work_date}`} className="border-t border-border">
                  <td className="py-2 whitespace-nowrap" title={r.work_date}>{dateLabel(r.work_date)}</td>
                  {admin && <td className="font-semibold">{nameOf(r)}</td>}
                  <td className={statusTone[r.status] ?? ""}>{statusLabel[r.status] ?? r.status}</td>
                  <td>{locationLabel[r.work_location] ?? r.work_location}</td>
                  <td>{r.check_in_at ? timeKarachi(r.check_in_at) : "—"}</td>
                  <td>
                    {r.check_out_at
                      ? timeKarachi(r.check_out_at)
                      : r.check_in_at
                        ? <span className="text-amber-600">Not checked out</span>
                        : "—"}
                  </td>
                  <td>{r.late_minutes ? r.late_minutes : "—"}</td>
                  <td>{workedHours(r.total_work_minutes)}</td>
                </tr>
              ))}
              {!loading && !error && !sorted.length && (
                <tr>
                  <td colSpan={cols} className="py-3 text-muted-foreground">
                    No office attendance for this month yet. Records appear here once the office attendance machine sends them.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
