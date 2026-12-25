import { BriefTag } from "./brief-tag";
import { MilestoneTag } from "./milestone-tag";
import { Pill } from "@/components/ui/pill";
import type { Project } from "@/lib/types";
import {
  calculateTimeLeft,
  projectStatusColor,
  projectStatusLabel,
  getProjectTheme,
} from "@/lib/utils";
import { TeamAvatarStack } from "./team-avatar-stack";

interface ProjectGridCardProps {
  project: Project;
  canEditProject: boolean;
  onOpenDetail: (project: Project, tab?: "overview" | "edit") => void;
}

export function ProjectGridCard({
  project,
  canEditProject,
  onOpenDetail,
}: ProjectGridCardProps) {
  const timeLeft = calculateTimeLeft(project.deadline, project.project_type);
  const theme = getProjectTheme(project.id);

  return (
    <div className="project-grid-surface group relative flex flex-col justify-between rounded-2xl border p-5 shadow-2xs transition">
      <div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span
              className="h-2.5 w-2.5 rounded-full shrink-0"
              style={{ backgroundColor: theme.hex }}
              title={`Project theme: ${theme.name}`}
            />
            {project.code && (
              <span className="font-mono text-[10px] font-semibold text-muted-foreground uppercase">
                {project.code}
              </span>
            )}
            <BriefTag project={project} />
            <MilestoneTag projectId={project.id} />
          </div>
          <Pill color={projectStatusColor(project.status)}>
            {projectStatusLabel(project.status)}
          </Pill>
        </div>
        <h3 className="mt-2 text-base font-semibold text-foreground">
          <button onClick={() => onOpenDetail(project, "overview")} className="text-left hover:text-[#7c6af2] transition">{project.name}</button>
        </h3>
        <p className="text-xs font-semibold text-muted-foreground mt-0.5">
          {project.client ? `Client: ${project.client}` : "Internal Project"}
        </p>
      </div>

      <div className="mt-6 border-t border-border pt-4 space-y-3">
        <div className="flex items-center justify-between text-xs font-semibold">
          <span className="text-muted-foreground">Leader</span>
          <span className="text-foreground">{project.leader}</span>
        </div>
        {canEditProject && (
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-muted-foreground">Deadline</span>
            <span className={`project-deadline-badge project-deadline-badge--${timeLeft.urgencyLevel}`}>
              {timeLeft.label}
            </span>
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <TeamAvatarStack members={project.team ?? []} />
          <div className="flex items-center gap-1">
            <button
              onClick={() => onOpenDetail(project, "overview")}
              className="rounded-lg border border-border px-3 py-1 text-xs font-semibold text-foreground hover:bg-subtle cursor-pointer"
            >
              Overview
            </button>
            {canEditProject && (
              <button
                onClick={() => onOpenDetail(project, "edit")}
                className="rounded-lg bg-strong px-3 py-1 text-xs font-semibold text-on-strong hover:bg-strong-hover cursor-pointer"
              >
                Edit
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
