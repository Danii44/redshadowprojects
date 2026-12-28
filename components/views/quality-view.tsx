"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  demoAction,
  department,
  emptySheet,
  hasAction,
  stages,
  manages,
  type QaAction,
  type Payload,
  type Workspace,
  type Sheet,
} from "@/lib/quality";
import { QualityForm } from "./quality-form";
import { Performance } from "./performance";
import "./quality.css";

export function QualityView({
  workspace: w,
  initial,
  preview = false,
  demo,
  setDemo,
}: {
  workspace: Workspace;
  initial?: string;
  preview?: boolean;
  demo?: Sheet[];
  setDemo?: (r: Sheet[]) => void;
}) {
  const [live, setLive] = useState<Sheet[]>([]);
  const sheets = demo ?? live;
  const [tab, setTab] = useState<"QA" | "Performance">("QA");
  const [id, setId] = useState(initial ?? "");
  const [team, setTeam] = useState("all");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("active");
  const [busy, setBusy] = useState(false),
    [ready, setReady] = useState(preview);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const db = supabase;
    if (preview || !db) return;
    let alive = true,
      seq = 0;
    async function load() {
      const request = ++seq;
      const rows: Sheet[] = [];
      for (;;) {
        const r = await db!
          .from("project_quality")
          .select("*")
          .order("project_id")
          .range(rows.length, rows.length + 499);
        if (!alive || request !== seq) return;
        if (r.error) {
          setError(
            "QA records are unavailable. Check the database migration and connection.",
          );
          setReady(false);
          return;
        }
        rows.push(...r.data);
        if (r.data.length < 500) break;
      }
      setLive(rows);
      setReady(true);
    }
    void load();
    const channel = db
      .channel("project-quality-" + w.me)
      .on(
        "postgres_changes",
        { schema: "public", table: "project_quality", event: "*" },
        load,
      )
      .subscribe();
    const timer = setInterval(load, 45000);
    return () => {
      alive = false;
      clearInterval(timer);
      void db.removeChannel(channel);
    };
  }, [preview, w.me, retry]);
  const selected = w.projects.find(
    (p) =>
      p.id === id &&
      (w.role !== "Team Member" || sheets.some((s) => s.project_id === id)),
  );
  const data = new Map(sheets.map((s) => [s.project_id, s]));
  const queue = w.projects
    .map((p) => {
      const s = data.get(p.id) ?? emptySheet(p.id);
      return {
        p,
        s,
        teamId: department(p, p.leader_id, w.teams, w.members),
        mine: hasAction(p, s, w),
        archived: ["closed", "delivered", "cancelled"].includes(p.status ?? ""),
      };
    })
    .filter(
      ({ p, s, mine, archived, teamId }) =>
        (team === "all" || team === teamId) &&
        (w.role !== "Team Member" || data.has(p.id)) &&
        (!archived || data.has(p.id)) &&
        (status === "all" ||
          // released-but-not-delivered stays here so the lead can press "Mark project Delivered"
          (status === "active" && !archived) ||
          (status === "mine" && mine && !archived) ||
          status === s.stage) &&
        [p.name, p.code, p.leader]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        Number(b.mine) - Number(a.mine) ||
        (a.p.deadline || "9999").localeCompare(b.p.deadline || "9999"),
    );
  const sheet = data.get(id) ?? emptySheet(id);
  async function save(action: QaAction, d: Payload) {
    if (busy || !selected || !manages(selected, w)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (preview) {
        const user = w.people.find((u) => u.id === w.me)!;
        setDemo?.([
          ...sheets.filter((s) => s.project_id !== id),
          demoAction(sheet, action, d, user),
        ]);
      } else {
        if (!supabase) throw Error("No database connection");
        const r = await supabase.rpc("record_project_quality", {
          pid: id,
          expected: sheet.version,
          decision: action,
          details: d,
        });
        if (r.error) throw Error(r.error.message);
        setLive((prev) => [...prev.filter((s) => s.project_id !== id), r.data]);
        setRetry((n) => n + 1);
      }
      setNotice(
        action === "brief"
          ? "Brief submitted for admin review."
          : action === "release"
            ? "Release recorded. The project can now be delivered."
            : "QA record saved.",
      );
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Try again.");
      setRetry((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="quality qa-stack">
      <header className="qa-line qa-hide">
        <div>
          <h1>Quality & performance</h1>
          <p className="qa-muted">
            {w.role === "Operations Lead"
              ? "Operations lead · All departments"
              : w.role === "Team Member"
                ? "Your assignments"
                : w.role === "Admin"
                  ? "Management reports"
                  : "Your projects"}
          </p>
        </div>
        <div className="flex gap-2">
          {(["QA", "Performance"] as const).map((t) => (
            <button
              key={t}
              disabled={busy}
              className="qa-btn"
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
            >
              {t === "QA" ? "Project QA" : t}
            </button>
          ))}
        </div>
      </header>
      {error && (
        <p role="alert" className="text-red">
          {error}{" "}
          <button
            className="qa-btn"
            onClick={() => {
              setError("");
              setRetry((n) => n + 1);
            }}
          >
            Refresh
          </button>
        </p>
      )}
      {notice && (
        <p className="qa-muted qa-hide" role="status">
          {notice}
        </p>
      )}
      {tab === "Performance" ? (
        <Performance workspace={w} sheets={sheets} />
      ) : !ready ? (
        !error && <p>Loading records…</p>
      ) : selected ? (
        <>
          <button
            disabled={busy}
            className="qa-back qa-hide"
            onClick={() => {
              setId("");
              setNotice("");
              setError("");
            }}
          >
            ← All QA records
          </button>
          <QualityForm
            key={id + sheet.stage}
            s={sheet}
            p={selected}
            w={w}
            save={save}
            busy={busy}
          />
        </>
      ) : (
        <>
          <div className="qa-tools">
            <label>
              Find project
              <input
                type="search"
                placeholder="Name, code or owner…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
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
              Show
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="active">Open (not delivered yet)</option>
                <option value="mine">Needs my action</option>
                {Object.entries(stages).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
                <option value="all">All records</option>
              </select>
            </label>
          </div>
          <div className="qa-panel">
            {queue.length > 0 && (
              <p className="qa-muted pb-3">
                {queue.length} {queue.length === 1 ? "project" : "projects"} ·{" "}
                {
                  queue.filter((r) => r.s.stage === "brief" && !r.archived)
                    .length
                }{" "}
                awaiting a brief
              </p>
            )}
            {!queue.length && <p>No projects match this selection.</p>}
            {queue.map(({ p, s, mine, archived, teamId }) => (
              <button
                key={p.id}
                className="qa-row"
                onClick={() => {
                  setId(p.id);
                  setNotice("");
                }}
              >
                <span>
                  <small>
                    {p.code} · {p.leader} ·{" "}
                    {w.teams.find((t) => t.id === teamId)?.name ??
                      "Shared or unassigned"}
                  </small>
                  <b>{p.name}</b>
                </span>
                <span>{p.deadline?.slice(0, 10) ?? "No fixed date"}</span>
                <span className={mine && !archived ? "text-primary" : ""}>
                  {stages[s.stage]} →
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
