import type { ProjectRow } from "@/lib/types";

/** Latest handoff package: "Brief v3 · 22 Dec". v1 = new project, v2+ = change round (update in Cliq). */
export function BriefTag({ project }: { project: Pick<ProjectRow, "brief_version" | "brief_updated_at"> }) {
  const v = project.brief_version;
  if (!v) return null;
  const date = project.brief_updated_at
    ? new Date(project.brief_updated_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })
    : "";
  const isUpdate = v > 1;
  return (
    <span
      title={
        isUpdate
          ? `Change round ${v - 1}: updated brief + client chat zip posted in Cliq${date ? ` on ${date}` : ""}`
          : `Handoff brief + client chat zip posted in Cliq${date ? ` on ${date}` : ""}`
      }
      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
        isUpdate ? "bg-amber-500/15 text-amber-600 dark:text-amber-400" : "bg-muted text-muted-foreground"
      }`}
    >
      Brief v{v}
      {date ? ` · ${date}` : ""}
    </span>
  );
}
