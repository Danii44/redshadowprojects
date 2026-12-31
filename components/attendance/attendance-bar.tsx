"use client";
// Top bar for everyone: Check in (Office / Home / Field) → working → Check out with the daily report.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { browserZone, deviceLabel, localDay, modeLabel, time, type AttendanceRow } from "@/lib/attendance";
import { pickShiftRow } from "@/lib/attendance-shift";

export function useTodayAttendance(profileId: string) {
  const [row, setRow] = useState<AttendanceRow | null>(null);
  const [ready, setReady] = useState(false);
  const [available, setAvailable] = useState(true);
  const load = useCallback(async () => {
    if (!supabase || !profileId) return;
    // Yesterday too: a night shift keeps its start date after midnight.
    const today = localDay();
    const r = await supabase
      .from("attendance")
      .select("*")
      .eq("user_id", profileId)
      .in("work_date", [localDay(new Date(Date.now() - 86400000)), today]);
    if (r.error) setAvailable(false);
    else setRow(pickShiftRow((r.data ?? []) as AttendanceRow[], today));
    setReady(true);
  }, [profileId]);
  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    const i = window.setInterval(() => void load(), 5 * 60000);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(i);
    };
  }, [load]);
  return { row, ready, available, reload: load, setRow };
}

export function CheckOutForm({
  row,
  onSaved,
  onCancel,
}: {
  row: AttendanceRow;
  onSaved: (r: AttendanceRow) => void;
  onCancel?: () => void;
}) {
  const [done, setDone] = useState(row.done_today ?? "");
  const [blocked, setBlocked] = useState(row.blockers ?? "");
  const [plan, setPlan] = useState(row.plan_tomorrow ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (!done.trim()) return setError("Write what you did today.");
    if (!supabase) return;
    setBusy(true);
    setError("");
    const r = await supabase.rpc("attendance_check_out", { day: row.work_date, done, blocked, plan });
    setBusy(false);
    if (r.error) return setError(r.error.message);
    onSaved(r.data as AttendanceRow);
  }
  const box = "w-full rounded-lg border border-border bg-card p-2 text-xs";
  return (
    <div className="flex flex-col gap-2">
      <label className="text-xs font-semibold">
        What I did today *
        <textarea className={box} rows={3} maxLength={2000} value={done} onChange={(e) => setDone(e.target.value)} placeholder="e.g. T1009 shaft + collar modelled, drawings 2 of 4 done" />
      </label>
      <label className="text-xs font-semibold">
        Blockers (optional – goes to the admins right away)
        <textarea className={box} rows={2} maxLength={1000} value={blocked} onChange={(e) => setBlocked(e.target.value)} />
      </label>
      <label className="text-xs font-semibold">
        Plan for tomorrow (optional)
        <textarea className={box} rows={2} maxLength={1000} value={plan} onChange={(e) => setPlan(e.target.value)} />
      </label>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={save} className="rounded-full bg-primary px-4 py-1.5 text-xs font-bold text-on-strong hover:bg-primary-hover disabled:opacity-50">
          {row.check_out_at ? "Update report" : "Check out & send report"}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold hover:bg-hover">
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

export function AttendanceBar({ profileId, onOpen }: { profileId: string; onOpen: () => void }) {
  const { row, ready, available, setRow } = useTodayAttendance(profileId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [checkingOut, setCheckingOut] = useState(false);
  if (!ready || !available) return null;

  async function checkIn(mode: "office" | "home" | "field") {
    if (!supabase) return;
    setBusy(true);
    setError("");
    const r = await supabase.rpc("attendance_check_in", { day: localDay(), work_mode: mode, note: "", tz: browserZone(), agent: deviceLabel() });
    setBusy(false);
    if (r.error) return setError(r.error.message);
    setRow(r.data as AttendanceRow);
  }

  if (!row)
    return (
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs">
        <b>You have not checked in today.</b>
        <span className="text-muted-foreground">Where are you working from?</span>
        {(["office", "home", "field"] as const).map((m) => (
          <button key={m} type="button" disabled={busy} onClick={() => checkIn(m)} className="rounded-full bg-primary px-3 py-1 text-xs font-bold text-on-strong hover:bg-primary-hover disabled:opacity-50">
            Check in · {modeLabel[m]}
          </button>
        ))}
        {error && <span className="text-red-600">{error}</span>}
      </div>
    );

  return (
    <div className="mb-4 rounded-2xl border border-border bg-card px-4 py-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`h-2 w-2 rounded-full ${row.check_out_at ? "bg-muted-foreground" : "bg-emerald-500"}`} />
        <b>
          {row.check_out_at
            ? `Checked out at ${time(row.check_out_at)} – daily report sent`
            : `Working (${modeLabel[row.mode]}) since ${time(row.check_in_at)}`}
        </b>
        {!checkingOut && (
          <button type="button" onClick={() => setCheckingOut(true)} className="rounded-full border border-border px-3 py-1 text-xs font-semibold hover:bg-hover">
            {row.check_out_at ? "Edit report" : "Check out + daily report"}
          </button>
        )}
        {row.work_date !== localDay() && !checkingOut && (
          // The shown shift started yesterday; a new day can still be started (e.g. after a forgotten check-out).
          <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
            Shift from yesterday.
            {(["office", "home", "field"] as const).map((m) => (
              <button key={m} type="button" disabled={busy} onClick={() => checkIn(m)} className="rounded-full border border-border px-3 py-1 text-xs font-semibold hover:bg-hover disabled:opacity-50">
                New check-in · {modeLabel[m]}
              </button>
            ))}
          </span>
        )}
        {error && <span className="text-red-600">{error}</span>}
        <button type="button" onClick={onOpen} className="ml-autotext-xs font-semibold text-muted-foreground hover:text-foreground">
          Attendance →
        </button>
      </div>
      {checkingOut && (
        <div className="mt-3">
          <CheckOutForm
            row={row}
            onSaved={(r) => {
              setRow(r);
              setCheckingOut(false);
            }}
            onCancel={() => setCheckingOut(false)}
          />
        </div>
      )}
    </div>
  );
}
