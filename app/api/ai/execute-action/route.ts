import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getAppRole } from "@/lib/utils";

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !publicKey) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  }

  const token = request.headers.get("authorization")?.replace("Bearer ", "");
  if (!token) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const client = createClient(url, publicKey);
  const { data: authData } = await client.auth.getUser(token);
  if (!authData.user) {
    return NextResponse.json({ error: "Invalid session." }, { status: 401 });
  }

  const { data: profile } = await client
    .from("users")
    .select("id, role")
    .eq("auth_user_id", authData.user.id)
    .single();

  const userProfileId = profile?.id;
  const userRole = getAppRole(profile?.role);

  const body = (await request.json()) as {
    actionType?: string;
    payload?: Record<string, string | null | undefined>;
  };
  const { actionType, payload } = body;

  if (!actionType || !payload) {
    return NextResponse.json({ error: "Invalid action payload." }, { status: 400 });
  }

  // Use service client for authorized executions if available, else user client
  const db = serviceKey ? createClient(url, serviceKey) : client;

  try {
    if (actionType === "create_task") {
      const { title, projectId, assigneeId, dueAt, priority } = payload;
      if (!title || !title.trim()) {
        return NextResponse.json({ error: "Task title is required." }, { status: 400 });
      }

      // Role check: Team Members can only create tasks for themselves
      const targetAssigneeId = userRole === "Team Member" ? userProfileId : (assigneeId || userProfileId);
      const initialStatus = targetAssigneeId ? "in_progress" : "open";

      const { data: newTask, error } = await db
        .from("tasks")
        .insert([
          {
            title: title.trim(),
            project_id: projectId || null,
            assignee_id: targetAssigneeId,
            created_by: userProfileId || null,
            due_at: dueAt ? new Date(dueAt).toISOString() : null,
            priority: priority || "normal",
            status: initialStatus,
          },
        ])
        .select()
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      if (projectId && targetAssigneeId) {
        const { data: proj } = await db
          .from("projects")
          .select("id, status")
          .eq("id", projectId)
          .maybeSingle();

        if (proj && (!proj.status || proj.status.toLowerCase() === "open")) {
          await db
            .from("projects")
            .update({ status: "in_progress", updated_at: new Date().toISOString() })
            .eq("id", projectId);
        }
      }

      return NextResponse.json({
        success: true,
        message: `Task "${title}" created successfully.`,
        task: newTask,
      });
    }

    if (actionType === "update_task") {
      const { taskId, status, priority } = payload;
      if (!taskId) {
        return NextResponse.json({ error: "Task ID is required." }, { status: 400 });
      }

      // Role check: Team Members can only update their own tasks
      if (userRole === "Team Member") {
        const { data: existingTask } = await db
          .from("tasks")
          .select("id, assignee_id, created_by")
          .eq("id", taskId)
          .single();
        if (
          !existingTask ||
          (existingTask.assignee_id !== userProfileId && existingTask.created_by !== userProfileId)
        ) {
          return NextResponse.json(
            { error: "Permission denied: Team Members can only modify their own tasks." },
            { status: 403 },
          );
        }
      }

      const updates: Record<string, string> = { updated_at: new Date().toISOString() };
      // Team Members submitting complete task go to in_review
      if (status) {
        updates.status = userRole === "Team Member" && ["completed", "closed"].includes(status.toLowerCase())
          ? "in_review"
          : status;
      }
      if (priority) updates.priority = priority;

      const { error } = await db.from("tasks").update(updates).eq("id", taskId);
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      return NextResponse.json({
        success: true,
        message: `Task updated successfully.`,
      });
    }

    if (actionType === "reschedule_task") {
      const { taskId, newDueAt } = payload;
      if (!taskId || !newDueAt) {
        return NextResponse.json({ error: "Task ID and new due date are required." }, { status: 400 });
      }

      // Role check: Team Members can only reschedule their own tasks
      if (userRole === "Team Member") {
        const { data: existingTask } = await db
          .from("tasks")
          .select("id, assignee_id, created_by")
          .eq("id", taskId)
          .single();
        if (
          !existingTask ||
          (existingTask.assignee_id !== userProfileId && existingTask.created_by !== userProfileId)
        ) {
          return NextResponse.json(
            { error: "Permission denied: Team Members can only reschedule their own tasks." },
            { status: 403 },
          );
        }
      }

      const { error } = await db
        .from("tasks")
        .update({
          due_at: new Date(newDueAt).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", taskId);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      return NextResponse.json({
        success: true,
        message: `Task rescheduled to ${new Date(newDueAt).toLocaleDateString()}.`,
      });
    }

    return NextResponse.json({ error: "Unknown action type." }, { status: 400 });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Action execution failed";
    return NextResponse.json({ error: errorMsg }, { status: 500 });
  }
}
