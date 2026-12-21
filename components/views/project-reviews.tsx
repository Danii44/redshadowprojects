import type { Project, Task } from "@/lib/types";
import { isProjectInRevision } from "@/lib/utils";

export type ReviewLink = {
  projectId: string;
  tab: "task" | "project";
  taskId?: string;
};

export function ProjectReviews({
  project,
  tasks,
  open,
}: {
  project: Project;
  tasks: Task[];
  open: (link: ReviewLink) => void;
}) {
  const related = tasks.filter((t) => t.project_id === project.id);
  const pending = related.filter((t) => t.status === "in_review");
  const changes = related.filter((t) => t.status === "in_revision");
  const active = isProjectInRevision(project);
  const latest = project.revisions
    ?.slice()
    .sort((a, b) => b.number - a.number)[0];
  const btn =
    "flex min-h-11 items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-left text-sm font-semibold hover:bg-subtle";
  return (
    <section
      aria-label="Project reviews"
      className="space-y-3 rounded-2xl border border-border bg-subtle p-4 text-foreground"
    >
      <h3 className="text-sm font-semibold">Reviews & revisions</h3>
      <p className="text-xs text-muted-foreground">
        {pending.length} awaiting task review · {changes.length}{" "}
        {changes.length === 1 ? "needs" : "need"} changes
      </p>
      {["delivered", "closed"].includes(project.status ?? "") &&
        related.some(
          (t) => !["completed", "closed", "cancelled"].includes(t.status),
        ) && (
          <p className="text-xs text-red">
            This project is {project.status} with unfinished tasks. Check them
            before closing the remaining work.
          </p>
        )}
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          className={btn}
          type="button"
          onClick={() => open({ projectId: project.id, tab: "task" })}
        >
          Task reviews{" "}
          <span className="text-primary">
            {pending.length + changes.length} →
          </span>
        </button>
        <button
          className={btn}
          type="button"
          disabled={!active}
          onClick={() => open({ projectId: project.id, tab: "project" })}
        >
          Full project{" "}
          <span
            className={
              active ? "text-primary" : "text-xs text-muted-foreground"
            }
          >
            {active ? "Open →" : "No pending review"}
          </span>
        </button>
      </div>
      {latest && (
        <details className="text-sm">
          <summary className="cursor-pointer py-1 font-medium">
            Revision history · {project.revisions?.length}
          </summary>
          {project.revisions
            ?.slice()
            .sort((a, b) => b.number - a.number)
            .map((r) => (
              <div key={r.id} className="mt-2 border-t border-border pt-2">
                <b>
                  R{r.number} · {r.state.replaceAll("_", " ")}
                </b>
                {r.notes && (
                  <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {r.notes}
                  </p>
                )}
              </div>
            ))}
        </details>
      )}
    </section>
  );
}
