"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  milestoneStatusLabel,
  projectMilestones,
  reloadMilestoneData,
  shortDate,
  useMilestoneData,
  type Milestone,
  type MilestoneStatus,
} from "@/lib/milestones";
import type { Project } from "@/lib/types";

type Draft = { seq: number; title: string; due_date: string; status: MilestoneStatus };

/**
 * Milestone plan + "Deliver milestone" inside the QA sheet.
 * Leads need the QA release first; admins may deliver without it (logged in QA history).
 * Delivering a milestone that is not the last keeps the project In Progress, starts the
 * next milestone, moves the deadline and sends the QA sheet back to the work log.
 */
export function MilestonePanel({
  p,
  stage,
  canEdit,
  isAdmin,
}: {
  p: Project;
  stage: string;
  canEdit: boolean;
  isAdmin: boolean;
}) {
  const { milestones, available, ready } = useMilestoneData();
  const list = projectMilestones(milestones, p.id);
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState<Draft[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  if (ready && !available) return null; // migration not applied yet
  const closed = ["delivered", "closed", "cancelled"].includes(p.status ?? "");
  const running = list.find((m) => m.status === "in_progress");
  const last = running && !list.some((m) => m.seq > running.seq && m.status === "not_started");

  function startEdit() {
    setRows(
      list.length
        ? list.map((m) => ({ seq: m.seq, title: m.title, due_date: m.due_date ?? "", status: m.status }))
        : [
            { seq: 1, title: "", due_date: p.deadline?.slice(0, 10) ?? "", status: "in_progress" },
            { seq: 2, title: "", due_date: "", status: "not_started" },
          ],
    );
    setError("");
    setNotice("");
    setEditing(true);
  }
  const locked = (r: Draft) =>
    list.some((m) => m.seq === r.seq && (m.status === "delivered" || m.status === "approved"));

  async function call(fn: string, args: Record<string, unknown>, ok: string) {
    if (!supabase || busy) return false;
    setBusy(true);
    setError("");
    setNotice("");
    const r = await supabase.rpc(fn, args);
    setBusy(false);
    if (r.error) {
      setError(r.error.message);
      return false;
    }
    setNotice(ok);
    await reloadMilestoneData();
    return true;
  }

  async function save() {
    const clean = rows
      .map((r, i) => ({ ...r, seq: i + 1, title: r.title.trim() }))
      .filter((r) => r.title);
    if (clean.filter((r) => r.status === "in_progress").length > 1) {
      setError("Only one milestone can be In progress.");
      return;
    }
    if (await call("save_project_milestones", { pid: p.id, items: clean }, "Milestones saved.")) setEditing(false);
  }

  async function deliver(m: Milestone) {
    const released = stage === "released";
    const finalText = last
      ? "This is the LAST milestone: the project will be marked Delivered."
      : "The project stays In Progress, the next milestone starts and its due date becomes the project deadline. The QA sheet goes back to the work log (brief and designer are kept).";
    const override = released ? "" : "\n\nQA is NOT released. As admin you can deliver anyway – this is written to the QA history.";
    if (!window.confirm(`Deliver milestone ${m.seq} – ${m.title}?\n\n${finalText}${override}`)) return;
    await call("deliver_milestone", { pid: p.id, mseq: m.seq }, last ? "Final milestone delivered – project marked Delivered." : `Milestone ${m.seq} delivered. Next milestone started.`);
  }

  return (
    <section className="qa-panel qa-stack">
      <div className="qa-line">
        <h3>Milestones</h3>
        {canEdit && !closed && !editing && (
          <button className="qa-btn" disabled={busy} onClick={startEdit}>
            {list.length ? "Edit milestones" : "Add milestones"}
          </button>
        )}
      </div>
      {!list.length && !editing && (
        <p className="qa-muted">
          Single delivery. For a milestone order, add the milestones so each one can be delivered without closing the project.
        </p>
      )}
      {!editing &&
        list.map((m) => (
          <div key={m.id} className="qa-line">
            <div>
              <b>
                M{m.seq} · {m.title}
              </b>
              <small>
                {milestoneStatusLabel[m.status]}
                {m.due_date ? " · due " + shortDate(m.due_date) : ""}
                {m.delivered_at ? " · delivered " + shortDate(m.delivered_at) : ""}
              </small>
            </div>
            {m.status === "in_progress" && canEdit && !closed && (
              <button
                className="qa-btn qa-primary"
                disabled={busy || (stage !== "released" && !isAdmin)}
                title={stage !== "released" && !isAdmin ? "Release the QA sheet first" : ""}
                onClick={() => deliver(m)}
              >
                {last ? "Deliver final milestone" : "Deliver milestone"}
              </button>
            )}
          </div>
        ))}
      {running && canEdit && !closed && stage !== "released" && !editing && (
        <p className="qa-muted">
          Finish the QA sheet for this milestone (work log → checklist → verification → release), then deliver it here.
          {isAdmin ? " Admins can deliver without the release; it is logged." : ""}
        </p>
      )}
      {editing && (
        <div className="qa-stack">
          {rows.map((r, i) => (
            <div key={i} className="qa-line">
              <b>M{i + 1}</b>
              <input
                className="grow"
                placeholder="Milestone title, e.g. Concepts + feasibility"
                maxLength={200}
                value={r.title}
                disabled={locked(r)}
                onChange={(e) => setRows((o) => o.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
              />
              <input
                type="date"
                aria-label="Due date"
                value={r.due_date}
                disabled={locked(r)}
                onChange={(e) => setRows((o) => o.map((x, j) => (j === i ? { ...x, due_date: e.target.value } : x)))}
              />
              <select
                aria-label="Status"
                value={r.status}
                disabled={locked(r)}
                onChange={(e) =>
                  setRows((o) => o.map((x, j) => (j === i ? { ...x, status: e.target.value as MilestoneStatus } : x)))
                }
              >
                {(Object.keys(milestoneStatusLabel) as MilestoneStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {milestoneStatusLabel[s]}
                  </option>
                ))}
              </select>
              {!locked(r) && (
                <button className="qa-btn" onClick={() => setRows((o) => o.filter((_, j) => j !== i))}>
                  Remove
                </button>
              )}
            </div>
          ))}
          <div className="flex gap-2">
            <button
              className="qa-btn"
              disabled={rows.length >= 20}
              onClick={() => setRows((o) => [...o, { seq: o.length + 1, title: "", due_date: "", status: "not_started" }])}
            >
              + Milestone
            </button>
            <button className="qa-btn qa-primary" disabled={busy} onClick={save}>
              Save milestones
            </button>
            <button className="qa-btn" disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
          <p className="qa-muted">
            Due date = our internal deadline for that milestone. Exactly one milestone should be In progress.
          </p>
        </div>
      )}
      {error && <p role="alert" className="text-red">{error}</p>}
      {notice && <p className="qa-muted" role="status">{notice}</p>}
    </section>
  );
}
