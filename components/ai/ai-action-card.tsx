"use client";

import React, { useState } from "react";
import { Check, Calendar, AlertCircle, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";

export interface ProposedAction {
  type: "create_task" | "update_task" | "reschedule_task";
  title?: string;
  projectId?: string | null;
  assigneeId?: string | null;
  dueAt?: string | null;
  priority?: string;
  taskId?: string;
  taskTitle?: string;
  status?: string;
  newDueAt?: string;
  reason?: string;
}

interface AIActionCardProps {
  action: ProposedAction;
  onExecuted: (message: string) => void;
  onDismiss: () => void;
}

export function AIActionCard({ action, onExecuted, onDismiss }: AIActionCardProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    if (!supabase) {
      setError("Database connection not ready.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;

      if (!token) {
        setError("Not signed in.");
        setLoading(false);
        return;
      }

      const res = await fetch("/api/ai/execute-action", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          confirmed: true,
          actionType: action.type,
          payload: action,
        }),
      });

      const data = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) {
        throw new Error(data.error || "Failed to execute action.");
      }

      onExecuted(data.message || "Action completed successfully.");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error executing action.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="my-3 rounded-xl border border-[#7c6af2]/40 bg-[#1b1d24] p-4 shadow-lg animate-in fade-in duration-200">
      <div className="flex items-center justify-between border-b border-border pb-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-2 w-2 rounded-full bg-[#7c6af2]" />
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#7c6af2]">
            {action.type === "create_task" && "Proposed Task Creation"}
            {action.type === "update_task" && "Proposed Task Status Update"}
            {action.type === "reschedule_task" && "Proposed Task Reschedule"}
          </h4>
        </div>
        <span className="text-[10px] font-semibold text-muted-foreground uppercase">
          Requires Confirmation
        </span>
      </div>

      <div className="mt-3 space-y-2 text-xs">
        {action.type === "create_task" && (
          <>
            <div className="font-semibold text-foreground text-sm">
              &quot;{action.title}&quot;
            </div>
            <div className="flex flex-wrap gap-3 text-muted-foreground pt-1">
              {action.priority && (
                <span>
                  Priority: <strong className="text-foreground capitalize">{action.priority}</strong>
                </span>
              )}
              {action.dueAt && (
                <span className="flex items-center gap-1">
                  <Calendar size={12} />
                  Due: <strong className="text-foreground">{action.dueAt}</strong>
                </span>
              )}
            </div>
          </>
        )}

        {action.type === "update_task" && (
          <>
            <div className="font-semibold text-foreground text-sm">
              Update &quot;{action.taskTitle || "Task"}&quot;
            </div>
            <div className="flex flex-wrap gap-3 text-muted-foreground pt-1">
              {action.status && (
                <span>
                  New Status: <strong className="text-foreground capitalize">{action.status.replace("_", " ")}</strong>
                </span>
              )}
              {action.priority && (
                <span>
                  New Priority: <strong className="text-foreground capitalize">{action.priority}</strong>
                </span>
              )}
            </div>
          </>
        )}

        {action.type === "reschedule_task" && (
          <>
            <div className="font-semibold text-foreground text-sm">
              Reschedule &quot;{action.taskTitle || "Task"}&quot;
            </div>
            <div className="flex flex-wrap gap-3 text-muted-foreground pt-1">
              <span>
                New Deadline: <strong className="text-foreground">{action.newDueAt}</strong>
              </span>
              {action.reason && (
                <span className="italic text-muted-foreground block w-full mt-1">
                  Reason: {action.reason}
                </span>
              )}
            </div>
          </>
        )}

        {error && (
          <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-red-soft/30 p-2 text-xs font-semibold text-red">
            <AlertCircle size={14} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      <div className="mt-4 flex items-center justify-end gap-2 border-t border-border pt-3">
        <button
          type="button"
          onClick={onDismiss}
          disabled={loading}
          className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground transition cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={loading}
          className="flex items-center gap-1.5 rounded-lg bg-[#7c6af2] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#6b58e3] transition shadow-xs cursor-pointer disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 size={13} className="animate-spin" />
              Applying...
            </>
          ) : (
            <>
              <Check size={13} />
              Confirm &amp; Apply
            </>
          )}
        </button>
      </div>
    </div>
  );
}
