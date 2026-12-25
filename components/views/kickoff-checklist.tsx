"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  currentMilestone,
  kickoffItems,
  kickoffLabel,
  kickoffState,
  projectMilestones,
  reloadMilestoneData,
  shortDate,
  useMilestoneData,
  type Kickoff,
  type KickoffAnswer,
} from "@/lib/milestones";
import type { Project, Task, User } from "@/lib/types";

const tone: Record<string, string> = {
  missing: "bg-red-500/10 text-red-600 dark:text-red-400",
  outdated: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  needs_info: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  answered: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
  clear: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
};

export function KickoffBadge({ state }: { state: keyof typeof kickoffLabel }) {
  return (
    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${tone[state]}`}>
      {kickoffLabel[state]}
    </span>
  );
}

/** The form a designer fills before starting a project / milestone / change round. */
export function KickoffForm({
  project,
  existing,
  onDone,
}: {
  project: Project;
  existing?: Kickoff;
  onDone?: () => void;
}) {
  const [answers, setAnswers] = useState<KickoffAnswer[]>(() =>
    kickoffItems.map(() => ({ answer: "", note: "" })),
  );
  const [questions, setQuestions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  const anyNo = answers.some((a) => a.answer === "No");

  async function submit() {
    const list: string[] = [];
    answers.forEach((a, i) => {
      if (!a.answer) list.push(`Question ${i + 1} – choose Yes or No.`);
    });
    if (anyNo && !questions.trim() && !answers.some((a) => a.answer === "No" && a.note.trim()))
      list.push("You answered No – write what is missing or unclear (next to the No, or in the questions box).");
    setMissing(list);
    if (list.length || !supabase || busy) return;
    setBusy(true);
    setError("");
    const r = await supabase.rpc("submit_kickoff", { pid: project.id, answers, questions: questions.trim() });
    setBusy(false);
    if (r.error) return setError(r.error.message);
    await reloadMilestoneData();
    onDone?.();
  }

  return (
    <div className="flex flex-col gap-3">
      {existing?.lead_reply && (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 text-xs">
          <b>Team lead answered{existing.replied_at ? " · " + shortDate(existing.replied_at) : ""}:</b>
          <p className="mt-1 whitespace-pre-wrap">{existing.lead_reply}</p>
          {existing.questions && <p className="mt-1 text-muted-foreground">Your question: {existing.questions}</p>}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Answer honestly. Any “No” goes straight to your team lead so it gets fixed before you start, not after.
      </p>
      {kickoffItems.map((text, i) => (
        <div key={text} className="flex flex-col gap-1.5 rounded-xl border border-border p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium">
              {i + 1}. {text}
            </span>
            <div className="flex gap-1">
              {(["Yes", "No"] as const).map((v) => (
                <button
                  type="button"
                  key={v}
                  aria-pressed={answers[i].answer === v}
                  onClick={() => setAnswers((o) => o.map((a, j) => (j === i ? { ...a, answer: v } : a)))}
                  className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                    answers[i].answer === v
                      ? v === "Yes"
                        ? "border-emerald-500 bg-emerald-500/15 text-emerald-600"
                        : "border-red-500 bg-red-500/15 text-red-600"
                      : "border-border text-muted-foreground hover:bg-hover"
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
          {answers[i].answer === "No" && (
            <input
              className="h-8 rounded-lg border border-border bg-card px-2 text-xs"
              placeholder="What is missing or unclear?"
              maxLength={400}
              value={answers[i].note}
              onChange={(e) => setAnswers((o) => o.map((a, j) => (j === i ? { ...a, note: e.target.value } : a)))}
            />
          )}
        </div>
      ))}
      <label className="flex flex-col gap-1 text-xs font-medium">
        Questions for the team lead (optional – any question sends it to the lead)
        <textarea
          rows={3}
          maxLength={2000}
          className="rounded-lg border border-border bg-card p-2 text-xs"
          value={questions}
          onChange={(e) => setQuestions(e.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={submit}
        className="self-start rounded-full bg-primary px-4 py-2 text-xs font-bold text-on-strong hover:bg-primary-hover disabled:opacity-50"
      >
        {anyNo || questions.trim() ? "Send to team lead" : "Confirm – I am clear to start"}
      </button>
      {missing.length > 0 && (
        <div role="alert" className="flex flex-col gap-0.5 text-xs text-red-600">
          <b>Not sent yet – please fix:</b>
          {missing.map((m) => (
            <span key={m}>• {m}</span>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          Not sent: {error}
        </p>
      )}
    </div>
  );
}

/** People who work on a project (leader + members + task assignees). */
export function projectPeople(p: Project, tasks: Task[]) {
  return new Set(
    [
      p.leader_id,
      ...(p.project_members ?? []).map((m) => m.user_id),
      ...tasks.filter((t) => t.project_id === p.id && !["completed", "closed", "cancelled"].includes(t.status)).map((t) => t.assignee_id),
    ].filter(Boolean) as string[],
  );
}

/** Team dashboard card: projects where *I* still have to fill / redo the start checklist. */
export function KickoffCard({
  profileId,
  projects,
  tasks,
}: {
  profileId: string;
  projects: Project[];
  tasks: Task[];
}) {
  const { kickoffs, milestones, available, ready } = useMilestoneData();
  const [open, setOpen] = useState<string>("");
  if (!ready || !available || !profileId) return null;
  const mine = projects
    .filter((p) => !["delivered", "closed", "cancelled", "completed"].includes(p.status ?? ""))
    .filter((p) => p.leader_id !== profileId && projectPeople(p, tasks).has(profileId))
    .map((p) => {
      const k = kickoffs.find((x) => x.project_id === p.id && x.user_id === profileId);
      const m = currentMilestone(projectMilestones(milestones, p.id));
      return { p, k, m, state: kickoffState(k, p.brief_version, m?.seq) };
    })
    .filter((r) => r.state !== "clear");
  if (!mine.length) return null;
  return (
    <section className="rounded-3xl border border-amber-500/40 bg-amber-500/5 p-5 shadow-sm">
      <h2 className="text-sm font-bold">Start checklist – before you begin</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Confirm you have the brief, all files and a clear understanding of the job. New brief versions and new milestones need a fresh checklist.
      </p>
      <div className="mt-3 flex flex-col gap-2">
        {mine.map(({ p, k, m, state }) => (
          <div key={p.id} className="rounded-2xl border border-border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <b>{p.name}</b>
                <span className="text-muted-foreground">{p.code}</span>
                {p.brief_version ? <span className="text-muted-foreground">Brief v{p.brief_version}</span> : null}
                {m ? <span className="text-muted-foreground">M{m.seq} · {m.title}</span> : null}
                <KickoffBadge state={state} />
              </div>
              {state !== "needs_info" && (
                <button
                  type="button"
                  onClick={() => setOpen(open === p.id ? "" : p.id)}
                  className="rounded-full border border-border px-3 py-1 text-[11px] font-semibold hover:bg-hover"
                >
                  {open === p.id ? "Close" : state === "answered" ? "Read answer & confirm" : "Fill checklist"}
                </button>
              )}
            </div>
            {state === "needs_info" && (
              <p className="mt-2 text-xs text-muted-foreground">Sent to your team lead – you will get a notification when they answer.</p>
            )}
            {open === p.id && (
              <div className="mt-3">
                <KickoffForm project={p} existing={k} onDone={() => setOpen("")} />
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

/** Lead view inside the QA sheet: who is clear, who has questions; answer them here. */
export function KickoffLeadPanel({
  p,
  tasks,
  people,
  canAnswer,
  me,
}: {
  p: Project;
  tasks: Task[];
  people: User[];
  canAnswer: boolean;
  me: string;
}) {
  const { kickoffs, milestones, available, ready } = useMilestoneData();
  const [reply, setReply] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [self, setSelf] = useState(false);
  if (!ready || !available) return null;
  const m = currentMilestone(projectMilestones(milestones, p.id));
  const ids = [...projectPeople(p, tasks)];
  const name = (id: string) => people.find((u) => u.id === id)?.name ?? "Team member";
  const closed = ["delivered", "closed", "cancelled"].includes(p.status ?? "");

  async function answer(uid: string) {
    if (!supabase || busy) return;
    setBusy(true);
    setError("");
    const r = await supabase.rpc("answer_kickoff", { pid: p.id, uid, reply: (reply[uid] ?? "").trim() });
    setBusy(false);
    if (r.error) return setError(r.error.message);
    setReply((o) => ({ ...o, [uid]: "" }));
    await reloadMilestoneData();
  }

  return (
    <section className="qa-panel qa-stack">
      <h3>Team start checklist</h3>
      <p className="qa-muted">
        Each designer confirms the brief, files, requirements, deliverables and deadline before starting
        {m ? ` milestone ${m.seq}` : ""}{p.brief_version ? ` (brief v${p.brief_version})` : ""}. For information only – it never
        blocks a release or a status change; it shows who has not confirmed yet.
      </p>
      {ids.map((uid) => {
        const k = kickoffs.find((x) => x.project_id === p.id && x.user_id === uid);
        const state = kickoffState(k, p.brief_version, m?.seq);
        const noItems = (k?.answers ?? [])
          .map((a, i) => ({ ...a, i }))
          .filter((a) => a.answer === "No");
        return (
          <div key={uid} className="qa-stack" style={{ borderTop: "1px solid var(--border, #8882)", paddingTop: 8 }}>
            <div className="qa-line">
              <b>
                {name(uid)}
                {uid === p.leader_id ? " (lead)" : ""}
              </b>
              <KickoffBadge state={state} />
            </div>
            {k && state !== "outdated" && (noItems.length > 0 || k.questions) && (
              <div className="qa-stack">
                {noItems.map((a) => (
                  <small key={a.i}>
                    ✗ {kickoffItems[a.i]}
                    {a.note ? ` – ${a.note}` : ""}
                  </small>
                ))}
                {k.questions && <small>Question: {k.questions}</small>}
                {k.lead_reply && <small>Your answer: {k.lead_reply}</small>}
              </div>
            )}
            {canAnswer && !closed && state === "needs_info" && (
              <div className="qa-line">
                <input
                  className="grow"
                  placeholder="Answer / what you sent (files, explanation)…"
                  maxLength={2000}
                  value={reply[uid] ?? ""}
                  onChange={(e) => setReply((o) => ({ ...o, [uid]: e.target.value }))}
                />
                <button className="qa-btn" disabled={busy || !(reply[uid] ?? "").trim()} onClick={() => answer(uid)}>
                  Send answer
                </button>
              </div>
            )}
          </div>
        );
      })}
      {ids.includes(me) && !closed && (
        <details open={self} onToggle={(e) => setSelf((e.target as HTMLDetailsElement).open)}>
          <summary>Fill my own start checklist</summary>
          <KickoffForm
            project={p}
            existing={kickoffs.find((x) => x.project_id === p.id && x.user_id === me)}
            onDone={() => setSelf(false)}
          />
        </details>
      )}
      {error && <p role="alert" className="text-red">{error}</p>}
    </section>
  );
}
