"use client";

import React, { useState, useMemo, useRef } from "react";
import { Sparkles, ArrowRight, Loader2, Check, User as UserIcon, Calendar, Folder } from "lucide-react";
import type { Project, User } from "@/lib/types";
import { parseTaskMessage, type ParsedTaskResult } from "@/lib/task-message-parser";
import { supabase } from "@/lib/supabase";
import { syncProjectStatusOnTaskAssignment } from "@/lib/utils";

interface PromptToTaskBarProps {
  projects: Project[];
  users: User[];
  currentUserId?: string;
  currentUserName?: string;
  currentUserRole?: string;
  notify?: (message: string) => void;
  onTaskCreated?: () => void;
  className?: string;
}

export function PromptToTaskBar({
  projects,
  users,
  currentUserId,
  currentUserName = "You",
  currentUserRole = "Team Member",
  notify = () => {},
  onTaskCreated,
  className = "",
}: PromptToTaskBarProps) {
  const [input, setInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [lastCreated, setLastCreated] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const parsed: ParsedTaskResult | null = useMemo(() => {
    const trimmed = input.trim();
    if (!trimmed || trimmed.length < 3) return null;
    return parseTaskMessage(trimmed, {
      users,
      projects,
      currentUserId,
      currentUserName,
      currentUserRole,
    });
  }, [input, users, projects, currentUserId, currentUserName, currentUserRole]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!parsed || !parsed.title || submitting) return;

    if (!supabase) {
      notify("Database connection not ready.");
      return;
    }

    const isMember = currentUserRole === "Team Member";
    if (isMember && parsed.assigneeId && parsed.assigneeId !== currentUserId) {
      notify(`Team Members can only add tasks to their own queue. Assigned to ${currentUserName} instead.`);
    }

    const targetAssigneeId = isMember ? currentUserId : (parsed.assigneeId || currentUserId);
    const initialStatus = targetAssigneeId ? "in_progress" : "open";

    setSubmitting(true);
    try {
      const { error } = await supabase
        .from("tasks")
        .insert([
          {
            title: parsed.title,
            project_id: parsed.projectId || null,
            assignee_id: targetAssigneeId || null,
            created_by: currentUserId || null,
            due_at: parsed.dueAt || null,
            priority: parsed.priority,
            status: initialStatus,
          },
        ])
        .select()
        .single();

      if (error) {
        notify(`Failed to add task: ${error.message}`);
        return;
      }

      if (parsed.projectId && targetAssigneeId) {
        await syncProjectStatusOnTaskAssignment(supabase, parsed.projectId, targetAssigneeId);
      }

      const assigneeLabel = users.find((u) => u.id === targetAssigneeId)?.name || currentUserName;
      const projectLabel = projects.find((p) => p.id === parsed.projectId)?.name;
      const successMsg = `Task "${parsed.title}" added for ${assigneeLabel}${projectLabel ? ` in ${projectLabel}` : ""}!`;

      notify(successMsg);
      setLastCreated(parsed.title);
      setInput("");
      onTaskCreated?.();

      setTimeout(() => {
        setLastCreated(null);
      }, 4000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error creating task.";
      notify(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`rounded-2xl border border-primary/25 bg-card/90 backdrop-blur-md p-3 sm:p-4 shadow-sm transition hover:border-primary/40 ${className}`}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2 text-xs font-bold text-primary">
          <span className="flex h-5 w-5 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <Sparkles size={13} />
          </span>
          <span>Prompt to Task (Auto Message Parser)</span>
          <span className="text-[11px] font-normal text-muted-foreground hidden sm:inline">
            Paste any team update &amp; press Enter
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="e.g. Dani: working on 3D render for Nike due tomorrow..."
              className="w-full rounded-xl border border-border bg-subtle px-3.5 py-2.5 text-xs sm:text-sm font-medium text-foreground placeholder:text-muted-foreground/70 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
              disabled={submitting}
            />
            {lastCreated && (
              <span className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1 text-[11px] font-semibold text-emerald-500 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                <Check size={12} /> Added!
              </span>
            )}
          </div>

          <button
            type="submit"
            disabled={!parsed || submitting}
            className="flex items-center gap-1.5 rounded-xl bg-primary px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-bold text-on-strong transition hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-xs shrink-0"
          >
            {submitting ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <>
                <span>Add Task</span>
                <ArrowRight size={14} />
              </>
            )}
          </button>
        </div>

        {/* Live Detected Preview Pill Badges */}
        {parsed && parsed.title && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] text-muted-foreground animate-in fade-in duration-150">
            <span className="font-semibold text-foreground">Detected:</span>

            {/* Task Title */}
            <span className="inline-flex items-center gap-1 rounded-md bg-subtle px-2 py-0.5 font-bold text-foreground border border-border/80">
              📌 {parsed.title}
            </span>

            {/* Assignee */}
            <span className="inline-flex items-center gap-1 rounded-md bg-blue-500/10 text-blue-500 px-2 py-0.5 font-semibold border border-blue-500/20">
              <UserIcon size={11} />
              {parsed.assigneeName}
            </span>

            {/* Project */}
            {parsed.projectName && (
              <span className="inline-flex items-center gap-1 rounded-md bg-purple-500/10 text-purple-400 px-2 py-0.5 font-semibold border border-purple-500/20">
                <Folder size={11} />
                {parsed.projectName}
              </span>
            )}

            {/* Due Date */}
            {parsed.dueDateLabel && (
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 text-amber-500 px-2 py-0.5 font-semibold border border-amber-500/20">
                <Calendar size={11} />
                {parsed.dueDateLabel}
              </span>
            )}

            {/* Priority */}
            {parsed.priority !== "normal" && (
              <span className="inline-flex items-center gap-1 rounded-md bg-red-500/10 text-red-500 px-2 py-0.5 font-bold uppercase tracking-wider text-[10px] border border-red-500/20">
                ⚡ {parsed.priority}
              </span>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
