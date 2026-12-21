"use client";

import { useQueueField } from "@/hooks/use-workspace-view";
import type { ReviewLink } from "./project-reviews";
import { useRef, useState } from "react";
import {
  Check,
  ClipboardList,
  Folder,
  MessageCircle,
  Search,
} from "lucide-react";
import type { Project, Task, Role } from "@/lib/types";
import { isProjectInRevision } from "@/lib/utils";
import { canReviewProject, canReviewTask } from "@/lib/workflow";

export type Decision = "approved" | "changes_requested" | "submitted";
export type ReviewTarget =
  { kind: "task"; item: Task } | { kind: "project"; item: Project };
type Props = {
  role: Role;
  profileId: string;
  projects: Project[];
  tasks: Task[];
  onTask: (task: Task) => void;
  onProject: (id: string) => void;
  onMessage: (id: string) => void;
  decide: (
    target: ReviewTarget,
    decision: Decision,
    note: string,
  ) => Promise<boolean>;
  scope?: ReviewLink | null;
  initialTask?: string | null;
};

export function RevisionsView({
  role,
  profileId,
  projects,
  tasks,
  onTask,
  onProject,
  onMessage,
  decide,
  initialTask,
  scope,
}: Props) {
  const [tab, setTab] = useQueueField<"task" | "project">(
    "Revisions",
    "tab",
    scope?.tab ?? "task",
  );
  const [projectId, setProjectId] = useQueueField(
    "Revisions",
    "project",
    scope?.projectId,
  );
  const [taskId, setTaskId] = useQueueField("Revisions", "task", scope?.taskId);
  const selected = projects.find((p) => p.id === projectId);
  const [query, setQuery] = useQueueField("Revisions", "query", "");
  const [filter, setFilter] = useQueueField("Revisions", "filter", "all");
  const [editing, setEditing] = useState(initialTask ?? "");
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, string>>(
    {},
  );
  const note = feedbackDrafts[editing] ?? "";
  const [updates, setUpdates] = useState<Record<string, string>>({});
  const queueRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const queue: ReviewTarget[] = tasks
    .filter(
      (t) =>
        (!projectId || projectId === t.project_id) &&
        (!taskId || taskId === t.id) &&
        ["in_review", "in_revision"].includes(t.status),
    )
    .map((item) => ({ kind: "task", item }));
  const orders: ReviewTarget[] = projects
    .filter((p) => (!projectId || p.id === projectId) && isProjectInRevision(p))
    .map((item) => ({ kind: "project", item }));
  const items = (tab === "task" ? queue : orders)
    .map((target) => {
      const project =
        target.kind === "project"
          ? target.item
          : projects.find((p) => p.id === target.item.project_id);
      const revision = project?.revisions
        ?.filter(
          (r) =>
            !["approved", "completed", "closed", "cancelled"].includes(r.state),
        )
        .sort((a, b) => b.number - a.number)[0];
      const task = target.kind === "task" ? target.item : null;
      const returned = task
        ? task.status === "in_revision"
        : revision
          ? revision.state === "changes_requested"
          : project?.status === "revisions";
      const reviewer = task
        ? canReviewTask(role, profileId, task, projects)
        : canReviewProject(role, profileId, project) &&
          (returned ||
            role === "Admin" ||
            revision?.submitted_by !== profileId);
      const mine = returned
        ? task
          ? task.assignee_id === profileId
          : reviewer
        : reviewer;
      const title = task?.title ?? project?.name;
      const label = task
        ? [task.owner, project?.name ?? "Personal task"].join(" · ")
        : [
            project?.code,
            project?.leader,
            revision ? "Revision " + revision.number : "Full project",
          ]
            .filter(Boolean)
            .join(" · ");
      const feedback = task ? task.review_note : revision?.notes;
      const contact =
        task && task.assignee_id !== profileId
          ? task.assignee_id
          : project?.leader_id;
      return {
        target,
        task,
        project,
        title,
        label,
        feedback,
        returned,
        reviewer,
        mine,
        contact,
      };
    })
    .filter(
      (r) =>
        (filter === "all" ||
          (filter === "mine"
            ? r.mine
            : filter === "returned"
              ? r.returned
              : !r.returned)) &&
        [r.title, r.label, r.feedback]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => Number(b.mine) - Number(a.mine));
  async function act(target: ReviewTarget, decision: Decision) {
    if (busy) return;
    const index = items.findIndex(
      (row) => row.target.item.id === target.item.id,
    );
    setBusy(true);
    try {
      if (
        await decide(
          target,
          decision,
          decision === "changes_requested"
            ? note.trim()
            : decision === "submitted"
              ? (updates[target.item.id]?.trim() ?? "")
              : "",
        )
      ) {
        setUpdates((prev) => ({ ...prev, [target.item.id]: "" }));
        requestAnimationFrame(() => {
          const list = queueRef.current;
          const rows = list?.querySelectorAll("article");
          const next = rows?.[index] ?? rows?.[rows.length - 1] ?? list;
          if (
            next &&
            (!document.activeElement ||
              document.activeElement === document.body ||
              list?.contains(document.activeElement))
          )
            next.focus();
        });
        setEditing("");
        setFeedbackDrafts((prev) => ({ ...prev, [target.item.id]: "" }));
      }
    } finally {
      setBusy(false);
    }
  }
  const btn =
    "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border px-3 text-xs font-semibold hover:bg-subtle disabled:opacity-50";
  const primary =
    "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:brightness-110 disabled:opacity-50";
  return (
    <section className="mx-auto max-w-6xl space-y-5 pb-24 text-foreground">
      <div>
        <h1 className="text-2xl font-bold">Reviews & revisions</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {role === "Team Member"
            ? "Check feedback, update your work and resubmit the task."
            : role === "Admin"
              ? "Review submissions across the workspace. Approving a project revision keeps the project active."
              : "Review your projects and their tasks. An admin reviews your own submissions."}
        </p>
      </div>
      {(projectId || taskId) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-sm">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">
              {taskId ? "Selected task" : "Filtered by project"}
            </p>
            {selected ? (
              <button
                className="font-semibold hover:underline"
                onClick={() => onProject(selected.id)}
              >
                {selected.name} ↗
              </button>
            ) : (
              "Personal work"
            )}
          </div>
          <button
            className={btn}
            onClick={() => {
              setProjectId(undefined);
              setTaskId(undefined);
              setFilter("all");
              setQuery("");
            }}
          >
            Show all reviews
          </button>
        </div>
      )}
      <div
        className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap max-sm:[&>button]:px-1"
        aria-label="Review type"
      >
        {(["task", "project"] as const).map((kind) => (
          <button
            key={kind}
            aria-pressed={tab === kind}
            className={tab === kind ? primary : btn}
            onClick={() => {
              setTab(kind);
              setTaskId(undefined);
              setQuery("");
              setFilter("all");
            }}
          >
            {kind === "task" ? (
              <ClipboardList className="hidden min-[380px]:block" size={16} />
            ) : (
              <Folder className="hidden min-[380px]:block" size={16} />
            )}
            {kind === "task" ? "Task reviews" : "Full projects"} ·{" "}
            {kind === "task" ? queue.length : orders.length}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        <label className="flex min-w-0 grow items-center gap-2 rounded-xl border border-border bg-card px-3 focus-within:ring-2 focus-within:ring-primary">
          <Search size={16} />
          <input
            className="w-full min-w-0 bg-transparent py-3 text-sm outline-none"
            type="search"
            aria-label="Search reviews"
            placeholder="Search reviews…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select
          aria-label="Review status"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="w-full rounded-xl border border-border bg-card p-3 text-sm sm:w-auto"
        >
          <option value="all">All active</option>
          <option value="mine">Needs my action</option>
          <option value="pending">Awaiting review</option>
          <option value="returned">Changes requested</option>
        </select>
      </div>
      <div
        ref={queueRef}
        tabIndex={-1}
        className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card"
      >
        {!items.length && (
          <p className="p-8 text-center text-sm text-muted-foreground">
            {query || filter !== "all"
              ? "No reviews match these filters."
              : taskId
                ? "This task is no longer awaiting review."
                : "No pending " + tab + " reviews."}
          </p>
        )}
        {items.map(
          ({
            target,
            task,
            project,
            title,
            label,
            feedback,
            returned,
            reviewer,
            mine,
            contact,
          }) => {
            const id = target.item.id;
            return (
              <article
                tabIndex={-1}
                key={id}
                className="focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary space-y-3 p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0 flex-1 basis-56">
                    <p
                      className={
                        "mb-1 text-xs font-semibold " +
                        (returned ? "text-amber" : "text-primary")
                      }
                    >
                      {returned ? "Changes requested" : "Awaiting review"}
                      {mine ? " · Your turn" : ""}
                    </p>
                    <button
                      className="text-left font-semibold break-words hover:underline [overflow-wrap:anywhere]"
                      onClick={() => (task ? onTask(task) : onProject(id))}
                    >
                      {title}
                    </button>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {task && project ? (
                        <>
                          {task.owner} ·{" "}
                          <button
                            className="font-medium underline underline-offset-2"
                            onClick={() => onProject(project.id)}
                          >
                            {project.name}
                          </button>
                        </>
                      ) : (
                        label
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 max-sm:pr-12 max-sm:[&>button]:px-2">
                    {contact && contact !== profileId && (
                      <button
                        className={btn}
                        onClick={() => onMessage(contact)}
                      >
                        <MessageCircle size={15} />
                        Message
                      </button>
                    )}
                    {!returned && reviewer && editing !== id && (
                      <>
                        <button
                          disabled={busy}
                          className={btn}
                          onClick={() => {
                            setEditing(id);
                          }}
                        >
                          Request changes
                        </button>
                        <button
                          disabled={busy}
                          className={primary}
                          onClick={() => void act(target, "approved")}
                        >
                          <Check size={15} />
                          Approve {task ? "task" : "revision"}
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {task?.submission_note && !returned && (
                  <p className="whitespace-pre-wrap rounded-xl bg-subtle p-3 text-sm [overflow-wrap:anywhere]">
                    <b>Update</b> · {task.submission_note}
                  </p>
                )}
                {feedback && (
                  <p className="whitespace-pre-wrap rounded-xl bg-subtle p-3 text-sm [overflow-wrap:anywhere]">
                    <b>{returned ? "Feedback" : "Previous notes"}</b> ·{" "}
                    {feedback}
                  </p>
                )}
                {returned && mine && (
                  <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act(target, "submitted");
                    }}
                  >
                    <input
                      className="min-w-0 grow basis-52 rounded-xl border border-border bg-background px-3 py-2 text-base"
                      aria-label="Resubmission note"
                      placeholder="What changed? (optional)"
                      maxLength={1000}
                      value={updates[id] ?? ""}
                      onChange={(e) =>
                        setUpdates({ ...updates, [id]: e.target.value })
                      }
                    />
                    <button className={primary} disabled={busy}>
                      Resubmit {tab}
                    </button>
                  </form>
                )}
                {editing === id && !returned && reviewer && (
                  <form
                    className="space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (note.trim()) void act(target, "changes_requested");
                    }}
                  >
                    <textarea
                      required
                      aria-label="Requested changes"
                      maxLength={2000}
                      value={note}
                      onChange={(e) =>
                        setFeedbackDrafts({
                          ...feedbackDrafts,
                          [editing]: e.target.value,
                        })
                      }
                      placeholder="What needs changing before approval?"
                      className="w-full rounded-xl border border-border bg-background p-3 text-sm"
                    />
                    <div className="flex gap-2">
                      <button
                        className={primary}
                        disabled={busy || !note.trim()}
                      >
                        Send feedback
                      </button>
                      <button
                        className={btn}
                        type="button"
                        onClick={() => setEditing("")}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </article>
            );
          },
        )}
      </div>
    </section>
  );
}
