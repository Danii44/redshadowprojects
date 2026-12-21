import { useState } from "react";
import { performance, type Sheet, type Workspace } from "@/lib/quality";
export function Performance({
  workspace: w,
  sheets,
}: {
  workspace: Workspace;
  sheets: Sheet[];
}) {
  const [team, setTeam] = useState("all"),
    [days, setDays] = useState(30),
    [query, setQuery] = useState(""),
    [group, setGroup] = useState("all");
  const matching = (department: string) =>
    performance(w, sheets, days, department).filter(
      (r) =>
        (group === "all" || r.user.role === group) &&
        r.user.name.toLowerCase().includes(query.trim().toLowerCase()),
    );
  const rows = matching(team);
  const undated = rows.reduce((total, row) => total + row.undated, 0);
  return (
    <section className="qa-stack">
      <div className="qa-tools">
        <label>
          Department
          <select value={team} onChange={(e) => setTeam(e.target.value)}>
            <option value="all">All departments</option>
            {w.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            <option value="other">Shared or unassigned</option>
          </select>
        </label>
        <label>
          Activity
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="0">All time</option>
          </select>
        </label>
        {w.role !== "Team Member" && (
          <>
            <label>
              Role
              <select value={group} onChange={(e) => setGroup(e.target.value)}>
                <option value="all">All roles</option>
                <option value="project_leader">Team leads</option>
                <option value="team_member">Team members</option>
                <option value="admin">Admins</option>
              </select>
            </label>
            <label>
              Find a person
              <input
                type="search"
                placeholder="Search by name…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </>
        )}
      </div>
      <p className="qa-muted">
        Workload is current. The activity period covers completed tasks, reviews
        and QA signatures. Open a name to see the work behind each count.
      </p>
      {days > 0 && undated > 0 && (
        <p className="qa-muted">
          {undated} completed {undated === 1 ? "task has" : "tasks have"} no
          review date.{" "}
          <button className="underline" onClick={() => setDays(0)}>
            Include in all-time totals
          </button>
        </p>
      )}
      {w.role !== "Team Member" && team === "all" && (
        <details className="qa-panel">
          <summary>Compare departments</summary>
          {[...w.teams, { id: "other", name: "Shared or unassigned" }].map(
            (t) => {
              const groupRows = matching(t.id);
              return (
                <div key={t.id} className="qa-line">
                  <button className="qa-btn" onClick={() => setTeam(t.id)}>
                    {t.name}
                  </button>
                  <small>
                    {groupRows.flatMap((r) => r.ongoing).length} active ·{" "}
                    {groupRows.flatMap((r) => r.overdue).length} late ·{" "}
                    {groupRows.flatMap((r) => r.finished).length} completed ·{" "}
                    {
                      groupRows
                        .flatMap((r) => r.events)
                        .filter((e) => e.action === "verify").length
                    }{" "}
                    QA verified
                  </small>
                </div>
              );
            },
          )}
        </details>
      )}
      <div className="qa-panel">
        {!rows.length && <p>No people match these filters.</p>}
        {rows.map((r) => {
          const stats = [
            ["Active", r.ongoing.length],
            ["Late", r.overdue.length],
            ["Returned", r.returned.length],
            ["Completed", r.finished.length],
            [
              "On time",
              r.timed.length ? r.onTime.length + "/" + r.timed.length : "—",
            ],
            ["Leading", r.led.length],
            ["Reviews", r.reviews.length],
            [
              "QA verified",
              r.events.filter((e) => e.action === "verify").length,
            ],
          ];
          return (
            <details className="qa-person" key={r.user.id}>
              <summary>
                <span>
                  <b>
                    {r.user.name}
                    {!r.user.active && " · Inactive"}
                  </b>
                  <small>
                    {r.user.id === w.me && w.role === "Operations Lead"
                      ? "Operations lead"
                      : r.user.role === "project_leader"
                        ? "Team lead"
                        : r.user.role === "admin"
                          ? "Admin"
                          : "Team member"}
                  </small>
                </span>
                <span className="qa-stats">
                  {stats.map(([key, n]) => (
                    <span key={key}>
                      <small>{key}</small>
                      <b className={key === "Late" && n ? "text-red" : ""}>
                        {n}
                      </b>
                    </span>
                  ))}
                </span>
              </summary>
              <div className="qa-details">
                <p>
                  {r.submitted.length} awaiting review ·{" "}
                  {r.events.filter((e) => e.action === "brief").length} briefs
                  submitted ·{" "}
                  {r.events.filter((e) => e.action === "design").length} build
                  checklists ·{" "}
                  {r.events.filter((e) => e.action === "release").length}{" "}
                  releases
                </p>
                {r.led.length > 0 && (
                  <p>Leading {r.led.map((p) => p.name).join(", ")}</p>
                )}
                {[...r.ongoing, ...r.finished].map((t) => (
                  <div key={t.id} className="qa-line">
                    <span>
                      {t.title}
                      <small>{t.project}</small>
                    </span>
                    <span>
                      {t.state}
                      <small>
                        {t.due_at
                          ? "Due " + new Date(t.due_at).toLocaleDateString()
                          : "No deadline"}
                      </small>
                    </span>
                  </div>
                ))}
                {r.reviews.map((t) => (
                  <div key={"review" + t.id} className="qa-line">
                    Reviewed {t.title}
                    <small>
                      {new Date(t.reviewed_at!).toLocaleDateString()}
                    </small>
                  </div>
                ))}
              </div>
            </details>
          );
        })}
      </div>
      <details className="qa-muted">
        <summary>How these numbers are counted</summary>
        <p>
          On time compares the last submission with the due date for completed
          tasks with both timestamps. A dash means no comparable records. A
          dated period includes completed tasks with a recorded review date. All
          time also includes undated completions. Reviews count the latest
          recorded decision per task. Late work excludes tasks awaiting review.
          Department follows the saved project department, then the project
          team. Mixed teams are shared. Without either, a single personal
          department is used. Counts reflect accessible records and current
          ownership.
        </p>
      </details>
    </section>
  );
}
