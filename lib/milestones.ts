"use client";
// Milestones + team start checklist (migration 20261225_milestones_kickoff.sql).
// One shared store per browser tab: every tag / panel reads from it, so the
// project list does not fire one request per row. If the migration is not
// applied yet, the store stays empty and nothing else in the app breaks.
import { useSyncExternalStore } from "react";
import { supabase } from "@/lib/supabase";

export type MilestoneStatus =
  | "not_started"
  | "in_progress"
  | "delivered"
  | "approved"
  | "cancelled";
export type Milestone = {
  id: string;
  project_id: string;
  seq: number;
  title: string;
  due_date: string | null;
  status: MilestoneStatus;
  delivered_at: string | null;
};
/**
 * Milestone orders must be delivered milestone by milestone (QA sheet → Milestones box),
 * never by setting the whole project to Delivered/Closed from a status dropdown or the
 * dashboard Deliver button. Returns a message when that would skip open milestones.
 */
export async function openMilestoneBlock(projectId: string, targetStatus?: string | null): Promise<string | null> {
  // Only "delivered" is guarded; closing / cancelling an order stays possible.
  if (!supabase || targetStatus !== "delivered") return null;
  const { data, error } = await supabase
    .from("project_milestones")
    .select("seq,status")
    .eq("project_id", projectId);
  if (error || !data?.length) return null;
  const open = data.filter((m) => !["delivered", "approved", "cancelled"].includes(m.status));
  if (!open.length) return null;
  return `This order has ${open.length} open milestone${open.length > 1 ? "s" : ""}. Deliver it from the Milestones box in the QA sheet (one milestone at a time).`;
}

export type KickoffAnswer ={ answer: "Yes" | "No" | ""; note: string };
export type Kickoff = {
  project_id: string;
  user_id: string;
  brief_version: number | null;
  milestone_seq: number | null;
  answers: KickoffAnswer[];
  questions: string | null;
  status: "clear" | "needs_info" | "answered";
  lead_reply: string | null;
  replied_at: string | null;
  submitted_at: string;
};

export const milestoneStatusLabel: Record<MilestoneStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  delivered: "Delivered",
  approved: "Approved",
  cancelled: "Cancelled",
};

/** The 7 questions every designer answers before starting (order matters: stored by index). */
export const kickoffItems = [
  "I have read the full brief and the client chat (Cliq zip)",
  "All client files are received and open correctly (STEP, PDF, images…)",
  "Requirements, dimensions, tolerances and materials are clear to me",
  "I know the exact deliverables and file formats to send",
  "I know my task due date and the project deadline / current milestone",
  "My team lead has explained the job and answered my questions",
  "I know the next step when I finish (who reviews, where files go)",
];

type State = {
  ready: boolean;
  available: boolean;
  milestones: Milestone[];
  kickoffs: Kickoff[];
};
let state: State = { ready: false, available: false, milestones: [], kickoffs: [] };
const listeners = new Set<() => void>();
let started = false;
let loading: Promise<void> | null = null;

function emit(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export async function reloadMilestoneData() {
  const db = supabase;
  if (!db) return;
  if (loading) return loading;
  loading = (async () => {
    const [m, k] = await Promise.all([
      db.from("project_milestones").select("*").order("project_id").order("seq").limit(2000),
      db.from("project_kickoff").select("*").limit(2000),
    ]);
    emit({
      ready: true,
      available: !m.error,
      milestones: m.error ? [] : (m.data as Milestone[]),
      kickoffs: k.error ? [] : (k.data as Kickoff[]),
    });
  })().finally(() => {
    loading = null;
  });
  return loading;
}

function start() {
  if (started || typeof window === "undefined" || !supabase) return;
  started = true;
  void reloadMilestoneData();
  const db = supabase;
  db.channel("milestones-kickoff")
    .on("postgres_changes", { schema: "public", table: "project_milestones", event: "*" }, () => void reloadMilestoneData())
    .on("postgres_changes", { schema: "public", table: "project_kickoff", event: "*" }, () => void reloadMilestoneData())
    .subscribe();
  window.setInterval(() => {
    if (!document.hidden) void reloadMilestoneData();
  }, 90000);
}

function subscribe(l: () => void) {
  start();
  listeners.add(l);
  return () => listeners.delete(l);
}
const snapshot = () => state;
const serverSnapshot = () => state;

export function useMilestoneData() {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

export function projectMilestones(all: Milestone[], projectId: string) {
  return all.filter((m) => m.project_id === projectId).sort((a, b) => a.seq - b.seq);
}

export function currentMilestone(list: Milestone[]) {
  return list.find((m) => m.status === "in_progress");
}

/** Is this person's start checklist valid for the project as it is now? */
export function kickoffState(
  k: Kickoff | undefined,
  briefVersion: number | null | undefined,
  milestoneSeq: number | undefined,
): "missing" | "outdated" | "clear" | "needs_info" | "answered" {
  if (!k) return "missing";
  if ((k.brief_version ?? null) !== (briefVersion ?? null) || (k.milestone_seq ?? null) !== (milestoneSeq ?? null))
    return "outdated";
  return k.status;
}

export const kickoffLabel = {
  missing: "Not filled",
  outdated: "Redo (new brief / milestone)",
  clear: "Clear to start",
  needs_info: "Needs information",
  answered: "Lead answered – confirm again",
} as const;

export function shortDate(d?: string | null) {
  if (!d) return "";
  const date = new Date(d.length === 10 ? d + "T00:00:00" : d);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
