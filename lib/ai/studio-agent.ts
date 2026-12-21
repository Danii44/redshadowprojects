import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role } from "@/lib/types";
import { getAppRole } from "@/lib/utils";
import { parseTaskMessage } from "@/lib/task-message-parser";

export interface StudioAgentResponse {
  text: string;
  proposedAction: Record<string, unknown> | null;
}

interface ProjectRecord {
  id: string;
  name: string;
  code?: string | null;
  client?: string | null;
  status: string;
  priority?: string | null;
  deadline?: string | null;
  completion_percentage?: number | null;
  leader_id?: string | null;
}

interface TaskRecord {
  id: string;
  title: string;
  status: string;
  priority?: string | null;
  due_at?: string | null;
  project_id?: string | null;
  assignee_id?: string | null;
  created_by?: string | null;
  completion_percentage?: number | null;
  blocked_reason?: string | null;
}

interface UserRecord {
  id: string;
  name: string;
  email?: string | null;
  role?: string | null;
}

const OFF_TOPIC_PATTERNS = [
  /\b(write a poem|write a song|write poetry)\b/i,
  /\b(tell me a joke|weather in|recipe for|cooking)\b/i,
  /\b(bitcoin|crypto price|stock price|trading advice)\b/i,
  /\b(who won the|sports scores|celebrity news)\b/i,
  /\b(translate to french|translate to spanish|learn spanish)\b/i,
  /\b(write python code for snake|write a game)\b/i,
];

const REFUSAL_TEXT =
  "I can only help with projects, tasks, deadlines, schedules, and work planning in this workspace.";

/**
 * Pure built-in deterministic Studio Project Coordinator.
 * Custom-tailored for Red Shadow Designs workspace.
 * Features:
 * - Role-gated capabilities (Team Member vs Project Leader vs Admin)
 * - Proactive daily briefing on open/login
 * - Conversational task creation with guided questions
 * - Real-time Supabase synchronization
 */
export async function runBuiltinStudioAgent({
  query,
  projectIdContext,
  supabase,
  userProfileId,
  userRole = "Team Member",
  userName = "Team Member",
}: {
  query: string;
  history?: Array<{ role: string; content: string }>;
  projectIdContext?: string;
  supabase: SupabaseClient;
  userProfileId?: string;
  userRole?: Role;
  userName?: string;
}): Promise<StudioAgentResponse> {
  const cleanQuery = query.trim();

  // 1. Strict Scope Check
  if (OFF_TOPIC_PATTERNS.some((pattern) => pattern.test(cleanQuery))) {
    return {
      text: REFUSAL_TEXT,
      proposedAction: null,
    };
  }

  const role = getAppRole(userRole);
  const isMember = role === "Team Member";
  const isLeader = role === "Project Leader";

  const now = Date.now();

  // 2. Fetch real-time workspace data from Supabase
  const [projectsRes, tasksRes, usersRes, projectMembersRes] =
    await Promise.all([
      supabase
        .from("projects")
        .select(
          "id, name, code, status, priority, deadline, completion_percentage, leader_id",
        )
        .order("deadline", { ascending: true }),
      supabase
        .from("tasks")
        .select(
          "id, title, status, priority, due_at, project_id, assignee_id, created_by, completion_percentage, blocked_reason",
        )
        .order("due_at", { ascending: true }),
      supabase.from("users").select("id, name, role").eq("active", true),
      supabase.from("project_members").select("project_id, user_id"),
    ]);

  const allProjects: ProjectRecord[] = projectsRes.data || [];
  if (
    [projectsRes, tasksRes, usersRes, projectMembersRes].some(
      (res) => res.error,
    )
  )
    throw Error("Could not load your workspace. Please retry.");
  const led = new Set(
    allProjects.filter((p) => p.leader_id === userProfileId).map((p) => p.id),
  );
  const allTasks: TaskRecord[] = (tasksRes.data || []).filter(
    (t) =>
      role === "Admin" ||
      t.assignee_id === userProfileId ||
      (isLeader && led.has(t.project_id)),
  );
  const allProjectMembers: Array<{ project_id: string; user_id: string }> =
    projectMembersRes.data || [];
  const staff = new Set([
    userProfileId,
    ...allProjectMembers
      .filter((m) => led.has(m.project_id))
      .map((m) => m.user_id),
    ...allTasks.map((t) => t.assignee_id),
  ]);
  const allUsers: UserRecord[] = (usersRes.data || []).filter(
    (u) => role === "Admin" || staff.has(u.id),
  );

  const activeProjects = allProjects.filter(
    (p) =>
      !["delivered", "closed", "cancelled"].includes(
        (p.status || "").toLowerCase(),
      ),
  );
  const activeTasks = allTasks.filter(
    (t) =>
      !["completed", "closed", "cancelled"].includes(
        (t.status || "").toLowerCase(),
      ),
  );

  // Projects relevant to this user
  const memberProjectIds = new Set(
    allProjectMembers
      .filter((pm) => pm.user_id === userProfileId)
      .map((pm) => pm.project_id),
  );
  const userProjects = isMember
    ? activeProjects.filter(
        (p) =>
          memberProjectIds.has(p.id) ||
          allTasks.some(
            (t) => t.project_id === p.id && t.assignee_id === userProfileId,
          ),
      )
    : isLeader
      ? activeProjects.filter(
          (p) => p.leader_id === userProfileId || memberProjectIds.has(p.id),
        )
      : activeProjects;

  // Tasks relevant to this user
  const myActiveTasks = userProfileId
    ? activeTasks.filter((t) => t.assignee_id === userProfileId)
    : activeTasks;

  const myOverdueTasks = myActiveTasks.filter(
    (t) => t.due_at && new Date(t.due_at).getTime() < now,
  );

  const reviewTasks = isLeader
    ? activeTasks.filter(
        (t) =>
          ["in_review", "in_revision"].includes(t.status.toLowerCase()) &&
          userProjects.some((p) => p.id === t.project_id),
      )
    : activeTasks.filter((t) =>
        ["in_review", "in_revision"].includes(t.status.toLowerCase()),
      );

  const lowerQuery = cleanQuery.toLowerCase();
  if (
    /^(my tasks|mere kaam|mere tasks|aaj ka kaam|what is due|overdue|late tasks|pending reviews|revisions)\b/i.test(
      lowerQuery,
    )
  ) {
    const list = /review|revision/.test(lowerQuery)
      ? reviewTasks
      : /overdue|late/.test(lowerQuery)
        ? myOverdueTasks
        : /aaj|today|what is due/.test(lowerQuery)
          ? myActiveTasks.filter(
              (t) =>
                t.due_at &&
                new Date(t.due_at).toLocaleDateString("en-CA", {
                  timeZone: "Asia/Karachi",
                }) ===
                  new Date(now).toLocaleDateString("en-CA", {
                    timeZone: "Asia/Karachi",
                  }),
            )
          : myActiveTasks;
    return {
      text: list.length
        ? list
            .slice(0, 20)
            .map(
              (t) =>
                "• " +
                t.title +
                " · " +
                t.status.replaceAll("_", " ") +
                (t.due_at ? " · " + t.due_at.slice(0, 10) : ""),
            )
            .join("\n")
        : "No matching tasks.",
      proposedAction: null,
    };
  }

  const update = cleanQuery.match(
    /^(submit for review|submit task|start task|review ke liye bhejo)\s+(.+)$/i,
  );
  if (update) {
    const matches = myActiveTasks.filter(
      (t) =>
        t.title.toLowerCase() === update[2].trim().toLowerCase() &&
        t.status !== "in_review",
    );
    if (matches.length !== 1)
      return {
        text: "Use the exact title of one of your active tasks.",
        proposedAction: null,
      };
    const task = matches[0];
    const status =
      update[1].toLowerCase() === "start task" ? "in_progress" : "in_review";
    if (status === "in_review" && !task.project_id)
      return {
        text: "This is personal work. Complete it from My Work.",
        proposedAction: null,
      };
    return {
      text: "Confirm this change to " + task.title + "?",
      proposedAction: {
        type: "update_task",
        taskId: task.id,
        taskTitle: task.title,
        status,
      },
    };
  }

  // 3. INTENT: Proactive Role-Specific Daily Briefing (Triggered on login or when asking "briefing" / "hi")
  if (
    cleanQuery === "briefing" ||
    lowerQuery === "briefing" ||
    lowerQuery.startsWith("hello") ||
    lowerQuery.startsWith("hi ") ||
    lowerQuery === "hi" ||
    lowerQuery.includes("daily update") ||
    lowerQuery.includes("daily brief")
  ) {
    const lines: string[] = [];

    if (isMember) {
      lines.push(`### 👋 Good day, ${userName}! (Team Member)`);
      lines.push(
        "Here is your personal daily briefing and active work overview:\n",
      );

      if (myOverdueTasks.length > 0) {
        lines.push(`**🚨 Overdue Tasks (${myOverdueTasks.length}):**`);
        for (const t of myOverdueTasks.slice(0, 3)) {
          const proj = allProjects.find((p) => p.id === t.project_id);
          lines.push(
            `• **${t.title}** (${proj?.name || "General"}) — Past due!`,
          );
        }
        lines.push("");
      }

      lines.push(`**📋 Your Active Tasks (${myActiveTasks.length}):**`);
      if (myActiveTasks.length === 0) {
        lines.push("• *No active tasks assigned. You are all caught up!*");
      } else {
        for (const t of myActiveTasks.slice(0, 4)) {
          const proj = allProjects.find((p) => p.id === t.project_id);
          const due = t.due_at
            ? new Date(t.due_at).toLocaleDateString([], {
                month: "short",
                day: "numeric",
              })
            : "No deadline";
          lines.push(
            `• **${t.title}** (${proj?.name || "General"}) · Due: ${due} · ${t.completion_percentage ?? 0}% done`,
          );
        }
      }

      lines.push(`\n**📁 Assigned Projects (${userProjects.length}):**`);
      for (const p of userProjects.slice(0, 3)) {
        lines.push(
          `• **${p.name}** (${p.code || "Project"}) — ${p.completion_percentage ?? 0}% complete`,
        );
      }

      lines.push(
        "\n💡 *Need to log work or add a task? Just tell me what you're working on!*",
      );
      return { text: lines.join("\n"), proposedAction: null };
    }

    if (isLeader) {
      lines.push(`### 🛡️ Welcome back, ${userName}! (Project Leader)`);
      lines.push(
        "Here is your leadership briefing across your active projects:\n",
      );

      lines.push(`**📁 Projects You Lead (${userProjects.length}):**`);
      for (const p of userProjects.slice(0, 4)) {
        lines.push(
          `• **${p.name}** (${p.code || "Project"}) · Status: ${p.status.toUpperCase()} · Progress: ${p.completion_percentage ?? 0}%`,
        );
      }

      if (reviewTasks.length > 0) {
        lines.push(`\n**📬 Awaiting Review (${reviewTasks.length}):**`);
        for (const t of reviewTasks.slice(0, 3)) {
          const assignee = allUsers.find((u) => u.id === t.assignee_id);
          lines.push(
            `• **${t.title}** submitted by ${assignee?.name || "Member"}`,
          );
        }
      }

      lines.push(
        "\n💡 *You can create tasks, assign work to your team, or review deliverables.*",
      );
      return { text: lines.join("\n"), proposedAction: null };
    }

    // Admin Briefing
    lines.push(`### 👑 Studio Operations Briefing: ${userName} (Admin)`);
    lines.push(
      `• **Total Active Projects**: ${activeProjects.length} projects underway.`,
    );
    lines.push(
      `• **Active Studio Tasks**: ${activeTasks.length} tasks assigned across ${allUsers.length} team members.`,
    );
    lines.push(
      `• **Review Queue**: ${reviewTasks.length} deliverables awaiting approval.`,
    );
    lines.push(
      `• **Overdue Items**: ${allProjects.filter((p) => p.deadline && new Date(p.deadline).getTime() < now).length} projects, ${allTasks.filter((t) => t.due_at && new Date(t.due_at).getTime() < now).length} tasks.\n`,
    );
    lines.push(
      "💡 *You have full workspace administration. What would you like to review or update today?*",
    );

    return { text: lines.join("\n"), proposedAction: null };
  }

  // 4. INTENT: Conversational Task Creation & Natural Language Message Parsing
  const isMessageTaskIntent =
    /^(task banao|task bana do|add a task|create a task)\b/i.test(lowerQuery) ||
    lowerQuery.includes("create task") ||
    lowerQuery.includes("add task") ||
    lowerQuery.includes("new task") ||
    lowerQuery.includes("working on") ||
    lowerQuery.includes("worked on") ||
    lowerQuery.includes("i did ") ||
    lowerQuery.includes("i have to ") ||
    lowerQuery.includes("i need to ") ||
    lowerQuery.includes("add work") ||
    (!/reschedule|postpone|move task/i.test(cleanQuery) &&
      /^(?:from\s+)?[\w\s]+[:\-]/i.test(cleanQuery));

  if (isMessageTaskIntent) {
    // Check if query is too vague (e.g. "add a task", "create new task", "I need to do something")
    const isVague =
      cleanQuery.length < 15 &&
      (/^(please\s+)?(create|add|make)\s+(a\s+)?(new\s+)?task\s*$/i.test(
        cleanQuery,
      ) ||
        cleanQuery.toLowerCase() === "i need to add a task" ||
        cleanQuery.toLowerCase() === "add task");

    if (isVague) {
      const lines: string[] = [];
      lines.push(
        "I'd be glad to add that task for you! Could you please tell me:",
      );
      lines.push("1. **Title**: What is the task or deliverable?");
      lines.push(
        `2. **Project**: Which project does it belong to? (${userProjects
          .slice(0, 3)
          .map((p) => p.name)
          .join(", ")}, or type 'Personal' for general work).`,
      );
      lines.push(
        "3. **Deadline**: When is it due? (e.g. today, tomorrow, Friday).",
      );

      if (!isMember) {
        lines.push(
          "4. **Assignee**: Who should be assigned? (Me or a specific team member).",
        );
      }

      return { text: lines.join("\n"), proposedAction: null };
    }

    // Use intelligent Natural Language Parser
    const parsed = parseTaskMessage(
      cleanQuery
        .replace(/^(task banao|task bana do|create a task|add a task)\s*/i, "")
        .replace(/\bkal\b/gi, "tomorrow")
        .replace(/\baaj\b/gi, "today"),
      {
        users: allUsers,
        projects: allProjects,
        currentUserId: userProfileId,
        currentUserName: userName,
        currentUserRole: role,
      },
    );

    // Check if the user is asking to assign to someone else when they are only a Team Member
    if (isMember && parsed.assigneeId && parsed.assigneeId !== userProfileId) {
      return {
        text: `🔒 **Permission Notice**: As a **Team Member**, you can only add tasks to your **own personal work queue**.\n\nTo delegate or assign tasks to **${parsed.assigneeName}**, please ask your Project Leader or Admin. Would you like me to add this task to your own work queue instead?`,
        proposedAction: null,
      };
    }

    const resolvedDueAt = parsed.dueAt || null;
    const finalProjectId = parsed.projectId || projectIdContext || null;
    const resolvedProject = allProjects.find((p) => p.id === finalProjectId);

    if (finalProjectId && !resolvedProject)
      return { text: "Choose an accessible project.", proposedAction: null };
    const proposedAction = {
      type: "create_task",
      title: parsed.title,
      projectId: finalProjectId,
      assigneeId: parsed.assigneeId || userProfileId || null,
      dueAt: resolvedDueAt,
      priority: parsed.priority,
    };

    const text = `I parsed your message and prepared this task:\n\n• **Task**: ${parsed.title}\n• **Assigned To**: ${parsed.assigneeName} (${parsed.assigneeId === userProfileId ? "Your Queue" : "Assigned"})\n• **Project**: ${resolvedProject?.name || parsed.projectName || "General Work"}\n• **Due Date**: ${parsed.dueDateLabel || resolvedDueAt || "No deadline"}\n• **Priority**: ${parsed.priority.toUpperCase()}\n\nPlease click **Confirm Action** below to add it directly to the workspace:`;

    return { text, proposedAction };
  }

  // 5. INTENT: Priority & "What tasks should I prioritize today?"
  if (
    lowerQuery.includes("prioritize") ||
    lowerQuery.includes("priority") ||
    lowerQuery.includes("what should i do") ||
    lowerQuery.includes("my tasks today")
  ) {
    const lines: string[] = [];

    if (isMember) {
      lines.push(`### 🎯 Today's Recommended Priorities for ${userName}`);
      lines.push("Here are your assigned deliverables ranked by urgency:\n");

      if (myOverdueTasks.length > 0) {
        lines.push("**🚨 Overdue (Deliver First):**");
        for (const t of myOverdueTasks.slice(0, 3)) {
          const proj = allProjects.find((p) => p.id === t.project_id);
          lines.push(`• **${t.title}** (${proj?.name || "General"})`);
        }
        lines.push("");
      }

      const activeList = myActiveTasks.filter(
        (t) => !myOverdueTasks.includes(t),
      );
      if (activeList.length > 0) {
        lines.push("**⚡ In Progress & Next:**");
        for (const t of activeList.slice(0, 4)) {
          const proj = allProjects.find((p) => p.id === t.project_id);
          lines.push(
            `• **${t.title}** (${proj?.name || "General"}) · ${t.completion_percentage ?? 0}% completed`,
          );
        }
      } else if (myOverdueTasks.length === 0) {
        lines.push(
          "🎉 You have no pending tasks! Would you like to create a new task for your personal queue?",
        );
      }

      return { text: lines.join("\n"), proposedAction: null };
    }

    // Leader / Admin priorities
    lines.push(`### 🎯 Workspace Priorities (${role})`);
    if (reviewTasks.length > 0) {
      lines.push(
        `**📬 Submissions Awaiting Approval (${reviewTasks.length}):**`,
      );
      for (const t of reviewTasks.slice(0, 3)) {
        lines.push(`• **${t.title}** awaiting your review`);
      }
      lines.push("");
    }

    const urgentProj = activeProjects.filter(
      (p) =>
        ["critical", "high"].includes((p.priority || "").toLowerCase()) ||
        (p.deadline && new Date(p.deadline).getTime() < now),
    );
    if (urgentProj.length > 0) {
      lines.push("**⚡ High Priority Deliverables:**");
      for (const p of urgentProj.slice(0, 3)) {
        lines.push(
          `• **${p.name}** · ${p.completion_percentage ?? 0}% complete · Priority: ${p.priority || "Urgent"}`,
        );
      }
    }

    return { text: lines.join("\n"), proposedAction: null };
  }

  // 6. INTENT: Rescheduling Tasks with Permission Validation
  if (
    lowerQuery.includes("reschedule") ||
    lowerQuery.includes("move task") ||
    lowerQuery.includes("postpone")
  ) {
    const candidates = activeTasks.filter(
      (t) =>
        lowerQuery.includes(t.title.toLowerCase()) &&
        (role === "Admin" ||
          (t.project_id
            ? led.has(t.project_id)
            : t.assignee_id === userProfileId)),
    );
    const day = lowerQuery.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
    if (
      candidates.length !== 1 ||
      !day ||
      !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day
    )
      return {
        text: "Use the exact task title and a date, e.g. Reschedule Check dimensions to 2027-02-12. Project deadlines require a lead or admin.",
        proposedAction: null,
      };
    const candidateTask = candidates[0];
    const newDueDate = day;
    const proposedAction = {
      type: "reschedule_task",
      taskId: candidateTask.id,
      taskTitle: candidateTask.title,
      newDueAt: newDueDate,
      reason: "Adjusted to accommodate delivery schedule",
    };

    return {
      text: `I have prepared a reschedule proposal for **${candidateTask.title}** to **${newDueDate}**.\n\nPlease confirm below:`,
      proposedAction,
    };
  }

  // 7. INTENT: Workload & Team Capacity
  if (
    lowerQuery.includes("workload") ||
    lowerQuery.includes("capacity") ||
    lowerQuery.includes("who has")
  ) {
    if (isMember) {
      return {
        text: `### 📋 Your Current Workload (${userName})\n• You currently have **${myActiveTasks.length} active tasks** assigned to you.\n• **${myOverdueTasks.length} tasks** are overdue.\n\n*Full team workload distribution is accessible to Project Leaders and Admins.*`,
        proposedAction: null,
      };
    }

    const lines: string[] = [];
    lines.push("### 👥 Studio Team Workload Distribution");

    const countsByUser = new Map<string, number>();
    for (const t of activeTasks) {
      if (t.assignee_id) {
        countsByUser.set(
          t.assignee_id,
          (countsByUser.get(t.assignee_id) || 0) + 1,
        );
      }
    }

    for (const user of allUsers) {
      const taskCount = countsByUser.get(user.id) || 0;
      const statusIndicator =
        taskCount >= 5
          ? "🔴 Heavy"
          : taskCount >= 2
            ? "🟡 Normal"
            : "🟢 Available";
      lines.push(
        `• **${user.name}** (${user.role || "Member"}): **${taskCount} active tasks** — ${statusIndicator}`,
      );
    }

    return { text: lines.join("\n"), proposedAction: null };
  }

  // 8. INTENT: Specific Project Status
  const matchedProj = allProjects.find(
    (p) =>
      lowerQuery.includes(p.name.toLowerCase()) ||
      (p.code && lowerQuery.includes(p.code.toLowerCase())),
  );

  if (matchedProj) {
    const projTasks = allTasks.filter((t) => t.project_id === matchedProj.id);
    const completedT = projTasks.filter((t) =>
      ["completed", "closed"].includes((t.status || "").toLowerCase()),
    );
    const lines: string[] = [];
    lines.push(
      `### 📁 Project: ${matchedProj.name} (${matchedProj.code || "Code"})`,
    );
    lines.push(`• **Status**: ${matchedProj.status.toUpperCase()}`);
    lines.push(
      `• **Progress**: ${matchedProj.completion_percentage ?? 0}% completed`,
    );
    lines.push(
      `• **Tasks**: ${completedT.length}/${projTasks.length} tasks completed`,
    );

    if (projTasks.length > 0) {
      lines.push("\n**Active Deliverables:**");
      for (const t of projTasks
        .filter(
          (t) =>
            !["completed", "closed"].includes((t.status || "").toLowerCase()),
        )
        .slice(0, 4)) {
        lines.push(`- [ ] ${t.title} (${t.status})`);
      }
    }

    return { text: lines.join("\n"), proposedAction: null };
  }

  // 9. Default Workspace Status
  const lines: string[] = [];
  lines.push(`### 🤖 Red Shadow Studio Coordinator (${role})`);
  lines.push(
    `Hello ${userName}. All workspace project and task data is synchronized in real-time.\n`,
  );

  if (isMember) {
    lines.push(
      `You currently have **${myActiveTasks.length} active tasks** and **${userProjects.length} projects** assigned.`,
    );
    lines.push("You can chat with me to:");
    lines.push('• *"What tasks should I prioritize today?"*');
    lines.push('• *"I worked on design review, please add task"*');
    lines.push('• *"Show my upcoming deadlines"*');
  } else {
    lines.push(
      `You have **${activeProjects.length} active projects** and **${activeTasks.length} active tasks** in your studio.`,
    );
    lines.push("You can chat with me to:");
    lines.push('• *"What tasks should I prioritize today?"*');
    lines.push('• *"Assign new task to team member"*');
    lines.push('• *"Analyze team workload"*');
    lines.push('• *"Plan work for next week"*');
  }

  return { text: lines.join("\n"), proposedAction: null };
}
