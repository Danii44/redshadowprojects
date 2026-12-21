import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getAppRole } from "@/lib/utils";

const fail = (error: string, status = 400) =>
  NextResponse.json({ error }, { status });
const denied = () => fail("You don’t have permission for that action.", 403);
export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return fail("Database is not configured.", 503);
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return fail("Sign in first.", 401);
  const db = createClient(url, key, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user },
  } = await db.auth.getUser(token);
  if (!user) return fail("Invalid session.", 401);
  const { data: me } = await db
    .from("users")
    .select("id,role")
    .eq("auth_user_id", user.id)
    .eq("active", true)
    .single();
  if (!me) return denied();
  const role = getAppRole(me.role);
  const body = (await request.json().catch(() => null)) as {
    confirmed?: boolean;
    payload?: Record<string, string>;
    actionType: string;
  } | null;
  if (!body?.payload || body.confirmed !== true)
    return fail("Confirm the proposed action first.");
  const { actionType, payload: p } = body;
  const admin = role === "Admin";
  const priority = p.priority || "normal";
  if (!["none", "low", "normal", "high", "critical"].includes(priority))
    return fail("Invalid priority.");
  const date = actionType === "reschedule_task" ? p.newDueAt : p.dueAt;
  if (
    date != null &&
    (typeof date !== "string" || !Number.isFinite(Date.parse(date)))
  )
    return fail("Invalid deadline.");
  const due_at = date ? new Date(date).toISOString() : null;
  const canLead = async (id: string | null) => {
    if (admin) return true;
    if (role !== "Project Leader" || !id) return false;
    const { data } = await db
      .from("projects")
      .select("id")
      .eq("id", id)
      .eq("leader_id", me.id)
      .maybeSingle();
    return !!data;
  };
  if (actionType === "create_task") {
    if (typeof p.title !== "string" || !p.title.trim() || p.title.length > 300)
      return fail("Provide a short task title.");
    const assignee = p.assigneeId || me.id;
    const pid = p.projectId || null;
    if (pid) {
      const { data } = await db
        .from("projects")
        .select("id")
        .eq("id", pid)
        .maybeSingle();
      if (!data) return denied();
    }
    if (assignee !== me.id) {
      if (!(await canLead(pid))) return denied();
      const { data } = await db
        .from("users")
        .select("id")
        .eq("id", assignee)
        .eq("active", true)
        .maybeSingle();
      if (!data) return denied();
      if (!admin) {
        const member = await db
          .from("project_members")
          .select("id")
          .eq("project_id", pid)
          .eq("user_id", assignee)
          .maybeSingle();
        if (!member.data) return denied();
      }
    }
    const result = await db
      .from("tasks")
      .insert({
        title: p.title.trim(),
        project_id: pid,
        assignee_id: assignee,
        created_by: me.id,
        priority,
        due_at,
        status: "in_progress",
      })
      .select("id")
      .single();
    if (result.error)
      return fail("Task could not be created. Check the project and assignee.");
    return NextResponse.json({ success: true, message: "Task created." });
  }
  if (
    !["reschedule_task", "update_task"].includes(actionType) ||
    typeof p.taskId !== "string"
  )
    return fail("Unsupported action.");
  const { data: task } = await db
    .from("tasks")
    .select("id,project_id,assignee_id,status,updated_at")
    .eq("id", p.taskId)
    .maybeSingle();
  if (!task) return denied();
  const owner = task.assignee_id === me.id;
  const manager = await canLead(task.project_id);
  if (!manager && !owner) return denied();
  if (["completed", "closed", "cancelled", "in_review"].includes(task.status))
    return fail("Use Reviews or Tasks for this item.");
  const patch: Record<string, string> = {
    updated_at: new Date().toISOString(),
  };
  if (actionType === "reschedule_task") {
    if (!due_at) return fail("A deadline is required.");
    if (!manager && task.project_id) return denied();
    patch.due_at = due_at;
  } else {
    if (!["in_progress", "in_review"].includes(p.status))
      return fail("Use Reviews for decisions.");
    patch.status = p.status;
    if (p.status === "in_review") patch.submitted_at = patch.updated_at;
  }
  const { data, error } = await db
    .from("tasks")
    .update(patch)
    .eq("id", task.id)
    .eq("updated_at", task.updated_at)
    .select("id")
    .maybeSingle();
  if (error || !data)
    return fail(
      "Task changed or permission denied. Refresh before retrying.",
      409,
    );
  return NextResponse.json({ success: true, message: "Task updated." });
}
