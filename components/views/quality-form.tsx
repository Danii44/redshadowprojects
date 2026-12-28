import { useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  actions,
  checks,
  eligible,
  manages,
  stages,
  type Check,
  type Workspace,
  type QaAction,
  type Payload,
  type Sheet,
} from "@/lib/quality";
import type { Project } from "@/lib/types";
import { currentMilestone, kickoffLabel, kickoffState, projectMilestones, useMilestoneData } from "@/lib/milestones";
import { MilestonePanel } from "./milestone-panel";
import { KickoffLeadPanel } from "./kickoff-checklist";

/**
 * Simple QA sheet (Danish, 25 Dec 2026): one screen for the team lead.
 *   Responsible designer + 6 checks (Yes / N/A with reason) + "what was done" → Release for delivery.
 * Every missing item is listed in plain words next to the button, so nobody is left guessing.
 * Older multi-step records still show in the history.
 */
export function QualityForm({
  p,
  s,
  w,
  save,
  busy,
}: {
  p: Project;
  s: Sheet;
  w: Workspace;
  save: (a: QaAction, d: Payload) => Promise<boolean | undefined>;
  busy: boolean;
}) {
  const designers = eligible(p, w.tasks);
  if (s.designer_id) designers.add(s.designer_id);
  const lead = manages(p, w);
  const { kickoffs, milestones, available } = useMilestoneData();
  const options = w.people.filter((u) => designers.has(u.id) || (lead && u.id === w.me));
  const [designer, setDesigner] = useState(
    s.designer_id ?? (options.length === 1 ? options[0].id : designers.has(w.me) ? w.me : ""),
  );
  const [values, setValues] = useState<Check[]>(() => checks.map((_, i) => s.checks?.[i] ?? { answer: "", note: "" }));
  const [note, setNote] = useState("");
  const [change, setChange] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [confirmDeliver, setConfirmDeliver] = useState(false);
  const [deliveredNow, setDeliveredNow] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const name = (id?: string | null) => w.people.find((u) => u.id === id)?.name ?? "Unassigned";

  const unfinished = w.tasks.filter(
    (t) => t.project_id === p.id && !["closed", "completed", "cancelled"].includes(t.status),
  );
  const revisionPending =
    p.status === "revisions" ||
    p.revisions?.some((r) => !["approved", "completed", "closed", "cancelled"].includes(r.state));
  const closed = ["delivered", "closed", "cancelled"].includes(p.status ?? "");
  const active = lead && !closed;
  const released = s.stage === "released";
  const milestone = currentMilestone(projectMilestones(milestones, p.id));
  const lastRelease = [...s.history].reverse().find((h) => h.action === "release");

  const setCheck = (i: number, field: keyof Check, value: string) =>
    setValues((old) => old.map((item, j) => (i === j ? { ...item, [field]: value } : item)));

  function whatIsMissing() {
    const list: string[] = [];
    if (revisionPending) list.push("An open revision must be closed first (Reviews & revisions).");
    if (!designer) list.push("Choose the responsible designer.");
    values.forEach((c, i) => {
      if (!c.answer) list.push(`Check ${i + 1} – answer Yes or N/A: “${checks[i]}”.`);
      else if (c.answer === "N/A" && !c.note.trim()) list.push(`Check ${i + 1} – N/A needs a short reason.`);
    });
    if (!note.trim()) list.push("Write what was done / delivered (box at the bottom).");
    return list;
  }
  // Start checklist is information only: shown, never blocks the release (Danish, 25 Dec 2026).
  const kickoffInfo = available
    ? options
        .filter((u) => u.id !== p.leader_id || u.id === designer)
        .map((u) => {
          const k = kickoffs.find((x) => x.project_id === p.id && x.user_id === u.id);
          return { name: u.name, state: kickoffState(k, p.brief_version, milestone?.seq) };
        })
        .filter((x) => x.state !== "clear")
    : [];

  async function release() {
    setError("");
    setDone("");
    const list = whatIsMissing();
    setMissing(list);
    if (list.length || sending) return;
    if (!supabase) return setError("No database connection.");
    setSending(true);
    const r = await supabase.rpc("submit_qa_release", {
      pid: p.id,
      expected: s.version,
      designer,
      checks: values,
      note: note.trim(),
    });
    setSending(false);
    if (r.error) return setError(r.error.message);
    setDone(
      milestone
        ? "Released. Deliver the milestone in the Milestones box above."
        : "Released. The project can now be marked Delivered.",
    );
  }

  async function markDelivered() {
    if (!supabase || sending) return;
    // On-page confirm (window.confirm is blocked in some embedded browsers)
    if (!confirmDeliver) return setConfirmDeliver(true);
    setConfirmDeliver(false);
    setSending(true);
    setError("");
    const r = await supabase
      .from("projects")
      .update({ status: "delivered", updated_at: new Date().toISOString() })
      .eq("id", p.id)
      .select("id")
      .single();
    setSending(false);
    if (r.error) return setError(r.error.message);
    setDeliveredNow(true);
    setDone("Project marked Delivered.");
  }

  return (
    <article className="qa-sheet qa-stack">
      <div className="qa-line">
        <div>
          <small>
            {p.code} · {s.version ? "Record " + s.version : "New record"}
          </small>
          <h2>{p.name}</h2>
        </div>
        <button className="qa-btn qa-hide" onClick={() => window.print()}>
          Print report
        </button>
      </div>
      <div className="qa-info">
        {[
          ["Client", p.client || "Restricted or unset"],
          ["Due", p.deadline?.slice(0, 10) ?? "No fixed date"],
          ["Team lead", p.leader_id ? name(p.leader_id) : "Unassigned"],
          ["People on project", options.map((u) => u.name).join(", ") || "None assigned"],
          ["Brief", p.brief_version ? "v" + p.brief_version : "—"],
          ["QA status", released ? "Released for delivery" : s.stage === "brief" ? "Not started" : stages[s.stage]],
        ].map(([label, v]) => (
          <div key={label}>
            <small>{label}</small>
            {v}
          </div>
        ))}
      </div>

      <MilestonePanel p={p} stage={s.stage} canEdit={lead || w.role === "Admin"} isAdmin={w.role === "Admin"} />
      <KickoffLeadPanel p={p} tasks={w.tasks} people={w.people} canAnswer={lead || w.role === "Admin"} me={w.me} />

      <section className="qa-panel qa-stack">
        <h3>Delivery checklist{milestone ? ` – milestone ${milestone.seq}` : ""}</h3>

        {released && (
          <div className="qa-stack">
            <p>
              <b>✓ Released for delivery</b>
              {lastRelease ? ` by ${lastRelease.name} · ${new Date(lastRelease.at).toLocaleString()}` : ""}
            </p>
            {lastRelease?.data.note && <p className="whitespace-pre-wrap">{lastRelease.data.note}</p>}
            {(active || (w.role === "Admin" && !closed)) && !milestone && !deliveredNow && (
              <div className="qa-line">
                <button className="qa-btn qa-primary" disabled={sending} onClick={markDelivered}>
                  {sending ? "Saving…" : confirmDeliver ? `Yes, mark ${p.code} Delivered` : "Mark project Delivered"}
                </button>
                {confirmDeliver && !sending && (
                  <button className="qa-btn" type="button" onClick={() => setConfirmDeliver(false)}>
                    Cancel
                  </button>
                )}
              </div>
            )}
            {active && (
              <details className="qa-hide">
                <summary>Reopen the checklist (changes needed)</summary>
                <div className="qa-line">
                  <input
                    className="grow"
                    placeholder="Reason"
                    maxLength={1200}
                    value={change}
                    onChange={(e) => setChange(e.target.value)}
                  />
                  <button
                    className="qa-btn"
                    disabled={!change.trim() || busy}
                    onClick={() => save("return", { note: change.trim() })}
                  >
                    Reopen
                  </button>
                </div>
              </details>
            )}
          </div>
        )}

        {!released && !active && (
          <p className="qa-muted">
            {closed ? "Archived project." : "The team lead fills this checklist before delivery."}
          </p>
        )}

        {!released && active && (
          <div className="qa-stack">
            <p className="qa-muted">
              Fill everything below and press Release. If something is missing, the list under the button tells you exactly what.
            </p>
            <label>
              Responsible designer
              <select value={designer} onChange={(e) => setDesigner(e.target.value)}>
                <option value="">Choose…</option>
                {options.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
            {checks.map((text, i) => (
              <div className="qa-check" key={text}>
                <span>
                  {i + 1}. {text}
                </span>
                <div role="group" aria-label={text}>
                  {["Yes", "N/A"].map((answer) => (
                    <button
                      className="qa-btn"
                      key={answer}
                      aria-pressed={values[i].answer === answer}
                      onClick={() => setCheck(i, "answer", answer)}
                    >
                      {answer}
                    </button>
                  ))}
                </div>
                <input
                  aria-label={"Note for " + text}
                  placeholder={values[i].answer === "N/A" ? "Reason (required for N/A)…" : "Note (optional)…"}
                  value={values[i].note}
                  maxLength={400}
                  onChange={(e) => setCheck(i, "note", e.target.value)}
                />
              </div>
            ))}
            <label>
              What was done / delivered
              <textarea
                rows={3}
                maxLength={1200}
                placeholder="e.g. STEP + drawings V3 checked, BOM updated, files in Cliq"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            {unfinished.length > 0 && (
              <details>
                <summary>
                  {unfinished.length} unfinished {unfinished.length === 1 ? "task" : "tasks"} – check before release
                </summary>
                {unfinished.map((t) => (
                  <p key={t.id}>
                    {t.title} · {t.state} · {t.owner || name(t.assignee_id)}
                  </p>
                ))}
              </details>
            )}
            {kickoffInfo.length > 0 && (
              <p className="qa-muted">
                Start checklist (for information, does not block):{" "}
                {kickoffInfo.map((x) => `${x.name} – ${kickoffLabel[x.state]}`).join(" · ")}
              </p>
            )}
            <button className="qa-btn qa-primary" disabled={sending || busy} onClick={release}>
              {sending ? "Releasing…" : "Release for delivery"}
            </button>
            {missing.length > 0 && (
              <div role="alert" className="text-red qa-stack">
                <b>Not released yet – please fix:</b>
                {missing.map((m) => (
                  <span key={m}>• {m}</span>
                ))}
              </div>
            )}
            {error && (
              <p role="alert" className="text-red">
                Not released: {error}
              </p>
            )}
          </div>
        )}
        {error && released && (
          <p role="alert" className="text-red">
            {error}
          </p>
        )}
        {done && (
          <p role="status">
            <b>{done}</b>
          </p>
        )}
      </section>

      <details className="qa-panel qa-hide">
        <summary>History ({s.history.length})</summary>
        {s.history.map((h) => (
          <div key={h.version} className="qa-line">
            <div>
              {actions[h.action] ?? h.action} · {h.name}
              {h.data.note && <small>{h.data.note}</small>}
              {h.data.startChecklist && <small>Start checklist: {h.data.startChecklist}</small>}
              {h.data.checks && (
                <details>
                  <summary>Checklist</summary>
                  {h.data.checks.map((c, i) => (
                    <p key={i}>
                      {checks[i]} · {c.answer} {c.note}
                    </p>
                  ))}
                </details>
              )}
            </div>
            <small>{new Date(h.at).toLocaleString()}</small>
          </div>
        ))}
      </details>
    </article>
  );
}
