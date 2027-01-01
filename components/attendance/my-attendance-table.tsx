// A person's own attendance, one row per day (see lib/attendance-merge.ts for which source wins).
import type { MergedDay } from "@/lib/attendance-merge";

const TZ = "Asia/Karachi";
const time = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
// work_date is a plain calendar date, so it is formatted in UTC and cannot move to another day.
const dateLabel = (d: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "short" }).format(new Date(`${d}T00:00:00Z`));
const worked = (min: number | null) => (min === null ? "—" : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")} h`);

const statusLabel = { present: "Present", late: "Late", absent: "Absent", half_day: "Half day", weekend: "Weekend", leave: "Leave", holiday: "Holiday" };
const statusTone = { present: "text-emerald-600", late: "text-amber-600", absent: "text-red-600", half_day: "text-amber-600", weekend: "text-muted-foreground", leave: "text-sky-600", holiday: "text-muted-foreground" };
const whereLabel = { office: "Office", home: "Home", field: "Field / visit" };
const sourceLabel = { machine: "Office machine", portal: "Portal", both: "Machine + portal" };

export function MyAttendanceTable({ days, loading }: { days: MergedDay[]; loading: boolean }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-[11px] uppercase text-muted-foreground">
          <tr><th className="py-2">Date</th><th>Status</th><th>Where</th><th>In</th><th>Out</th><th>Worked</th><th>Source</th><th>Report</th></tr>
        </thead>
        <tbody className="[&_td]:py-2 [&_td]:pr-3">
          {days.map((d) => (
            <tr key={d.date} className="border-t border-border align-top">
              <td className="whitespace-nowrap">{dateLabel(d.date)}</td>
              <td className={statusTone[d.status]}>
                {statusLabel[d.status]}
                {d.lateMinutes > 0 && ` (${d.lateMinutes} min)`}
                {d.note && <span className="block text-amber-600">{d.note}</span>}
              </td>
              <td>{d.where ? whereLabel[d.where] : "—"}</td>
              <td>{d.inAt ? time(d.inAt) : "—"}</td>
              <td>{d.outAt ? time(d.outAt) : d.inAt ? <span className="text-amber-600">Not checked out</span> : "—"}</td>
              <td className="whitespace-nowrap">{worked(d.minutes)}</td>
              <td className="whitespace-nowrap text-muted-foreground">{sourceLabel[d.source]}</td>
              <td className="min-w-48 max-w-md whitespace-pre-wrap">
                {d.report ?? (d.inAt ? <span className="text-amber-600">No report</span> : "—")}
              </td>
            </tr>
          ))}
          {!days.length && !loading && <tr><td colSpan={8} className="py-3 text-muted-foreground">No attendance yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
