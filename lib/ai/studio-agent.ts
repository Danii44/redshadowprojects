import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role } from "@/lib/types";
import { getAppRole } from "@/lib/utils";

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
  const [projectsRes, tasksRes, usersRes, projectMembersRes] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name, code, client, status, priority, deadline, completion_percentage, leader_id")
      .order("deadline", { ascending: true }),
    supabase
      .from("tasks")
      .select("id, title, status, priority, due_at, project_id, assignee_id, created_by, completion_percentage, blocked_reason")
      .order("due_at", { ascending: true }),
    supabase
      .from("users")
      .select("id, name, email, role"),
    supabase
      .from("project_members")
      .select("project_id, user_id"),
  ]);

  const allProjects: ProjectRecord[] = projectsRes.data || [];
  const allTasks: TaskRecord[] = tasksRes.data || [];
  const allUsers: UserRecord[] = usersRes.data || [];
  const allProjectMembers: Array<{ project_id: string; user_id: string }> = projectMembersRes.data || [];

  const activeProjects = allProjects.filter(
    (p) => !["delivered", "closed", "cancelled"].includes((p.status || "").toLowerCase()),
  );
  const activeTasks = allTasks.filter(
    (t) => !["completed", "closed"].includes((t.status || "").toLowerCase()),
  );

  // Projects relevant to this user
  const memberProjectIds = new Set(
    allProjectMembers.filter((pm) => pm.user_id === userProfileId).map((pm) => pm.project_id),
  );
  const userProjects = isMember
    ? activeProjects.filter(
        (p) =>
          memberProjectIds.has(p.id) ||
          allTasks.some((t) => t.project_id === p.id && t.assignee_id === userProfileId),
      )
    : isLeader
      ? activeProjects.filter((p) => p.leader_id === userProfileId || memberProjectIds.has(p.id))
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
    : activeTasks.filter((t) => ["in_review", "in_revision"].includes(t.status.toLowerCase()));

  const lowerQuery = cleanQuery.toLowerCase();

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
      lines.push("Here is your personal daily briefing and active work overview:\n");

      if (myOverdueTasks.length > 0) {
        lines.push(`**🚨 Overdue Tasks (${myOverdueTasks.length}):**`);
        for (const t of myOverdueTasks.slice(0, 3)) {
          const proj = allProjects.find((p) => p.id === t.project_id);
          lines.push(`• **${t.title}** (${proj?.name || "General"}) — Past due!`);
        }
        lines.push("");
      }

      lines.push(`**📋 Your Active Tasks (${myActiveTasks.length}):**`);
      if (myActiveTasks.length === 0) {
        lines.push("• *No active tasks assigned. You are all caught up!*");
      } else {
        for (const t of myActiveTasks.slice(0, 4)) {
          const proj = allProjects.find((p) => p.id === t.project_id);
          const due = t.due_at ? new Date(t.due_at).toLocaleDateString([], { month: "short", day: "numeric" }) : "No deadline";
          lines.push(`• **${t.title}** (${proj?.name || "General"}) · Due: ${due} · ${t.completion_percentage ?? 0}% done`);
        }
      }

      lines.push(`\n**📁 Assigned Projects (${userProjects.length}):**`);
      for (const p of userProjects.slice(0, 3)) {
        lines.push(`• **${p.name}** (${p.code || "Project"}) — ${p.completion_percentage ?? 0}% complete`);
      }

      lines.push("\n💡 *Need to log work or add a task? Just tell me what you're working on!*");
      return { text: lines.join("\n"), proposedAction: null };
    }

    if (isLeader) {
      lines.push(`### 🛡️ Welcome back, ${userName}! (Project Leader)`);
      lines.push("Here is your leadership briefing across your active projects:\n");

      lines.push(`**📁 Projects You Lead (${userProjects.length}):**`);
      for (const p of userProjects.slice(0, 4)) {
        lines.push(`• **${p.name}** (${p.code || "Project"}) · Status: ${p.status.toUpperCase()} · Progress: ${p.completion_percentage ?? 0}%`);
      }

      if (reviewTasks.length > 0) {
        lines.push(`\n**📬 Awaiting Review (${reviewTasks.length}):**`);
        for (const t of reviewTasks.slice(0, 3)) {
          const assignee = allUsers.find((u) => u.id === t.assignee_id);
          lines.push(`• **${t.title}** submitted by ${assignee?.name || "Member"}`);
        }
      }

      lines.push("\n💡 *You can create tasks, assign work to your team, or review deliverables.*");
      return { text: lines.join("\n"), proposedAction: null };
    }

    // Admin Briefing
    lines.push(`### 👑 Studio Operations Briefing: ${userName} (Admin)`);
    lines.push(`• **Total Active Projects**: ${activeProjects.length} projects underway.`);
    lines.push(`• **Active Studio Tasks**: ${activeTasks.length} tasks assigned across ${allUsers.length} team members.`);
    lines.push(`• **Review Queue**: ${reviewTasks.length} deliverables awaiting approval.`);
    lines.push(`• **Overdue Items**: ${allProjects.filter((p) => p.deadline && new Date(p.deadline).getTime() < now).length} projects, ${allTasks.filter((t) => t.due_at && new Date(t.due_at).getTime() < now).length} tasks.\n`);
    lines.push("💡 *You have full workspace administration. What would you like to review or update today?*");

    return { text: lines.join("\n"), proposedAction: null };
  }

  // 4. INTENT: Conversational Task Creation & Clarification Questions
  if (
    lowerQuery.includes("create task") ||
    lowerQuery.includes("add task") ||
    lowerQuery.includes("new task") ||
    lowerQuery.includes("worked on") ||
    lowerQuery.includes("i did ") ||
    lowerQuery.includes("i have to ") ||
    lowerQuery.includes("i need to ") ||
    lowerQuery.includes("add work")
  ) {
    // Check if the user is asking to assign to someone else when they are only a Team Member
    if (isMember) {
      const mentionsOtherPerson = allUsers.some(
        (u) => u.id !== userProfileId && lowerQuery.includes(u.name.toLowerCase()),
      );
      if (mentionsOtherPerson) {
        return {
          text: "🔒 **Permission Notice**: As a **Team Member**, you can only add tasks to your **own personal work queue**.\n\nTo delegate or assign tasks to other team members, please ask your Project Leader or Admin. Would you like me to add this task to your own work list instead?",
          proposedAction: null,
        };
      }
    }

    // Try to extract project
    const matchedProject =
      allProjects.find(
        (p) => lowerQuery.includes(p.name.toLowerCase()) || (p.code && lowerQuery.includes(p.code.toLowerCase())),
      ) ||
      allProjects.find((p) => p.id === projectIdContext) ||
      userProjects[0];

    // Check if query is too vague (e.g. "add a task", "create new task", "I need to do something")
    const isVague =
      cleanQuery.length < 15 ||
      /^(please\s+)?(create|add|make)\s+(a\s+)?(new\s+)?task\s*$/i.test(cleanQuery) ||
      cleanQuery.toLowerCase() === "i need to add a task";

    if (isVague) {
      const lines: string[] = [];
      lines.push("I'd be glad to add that task for you! Could you please tell me:");
      lines.push("1. **Title**: What is the task or deliverable?");
      lines.push(
        `2. **Project**: Which project does it belong to? (${userProjects.slice(0, 3).map((p) => p.name).join(", ")}, or type 'Personal' for general work).`,
      );
      lines.push("3. **Deadline**: When is it due? (e.g. today, tomorrow, Friday).");

      if (!isMember) {
        lines.push("4. **Assignee**: Who should be assigned? (Me or a specific team member).");
      }

      return { text: lines.join("\n"), proposedAction: null };
    }

    // Extract title
    const extractedTitle = cleanQuery
      .replace(/^(please\s+)?(create|add|make|suggest)\s+(a\s+)?(task\s+breakdown\s+for|new\s+task|task)?\s*:?/i, "")
      .replace(/for project\s+.*$/i, "")
      .replace(/(due\s+(today|tomorrow|friday|monday|\d{4}-\d{2}-\d{2}))/i, "")
      .trim() || `Deliverable for ${matchedProject?.name || "Workspace"}`;

    const defaultDue = new Date(now + 2 * 86400000).toISOString().slice(0, 10);

    // Resolve assignee based on permissions
    let targetAssigneeId = userProfileId || null;
    let targetAssigneeName = userName;

    if (!isMember) {
      const mentionedUser = allUsers.find(
        (u) => lowerQuery.includes(u.name.toLowerCase()) || (u.email && lowerQuery.includes(u.email.toLowerCase())),
      );
      if (mentionedUser) {
        targetAssigneeId = mentionedUser.id;
        targetAssigneeName = mentionedUser.name;
      }
    }

    const proposedAction = {
      type: "create_task",
      title: extractedTitle,
      projectId: matchedProject?.id || null,
      assigneeId: targetAssigneeId,
      dueAt: defaultDue,
      priority: "normal",
    };

    const text = `I have structured this task for you:\n\n• **Title**: ${extractedTitle}\n• **Project**: ${matchedProject?.name || "General work"}\n• **Assigned To**: ${targetAssigneeName} (${isMember ? "Your queue" : "Assigned"})\n• **Due Date**: ${defaultDue}\n\nPlease click **Confirm Action** below to add it directly to the database:`;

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

      const activeList = myActiveTasks.filter((t) => !myOverdueTasks.includes(t));
      if (activeList.length > 0) {
        lines.push("**⚡ In Progress & Next:**");
        for (const t of activeList.slice(0, 4)) {
          const proj = allProjects.find((p) => p.id === t.project_id);
          lines.push(`• **${t.title}** (${proj?.name || "General"}) · ${t.completion_percentage ?? 0}% completed`);
        }
      } else if (myOverdueTasks.length === 0) {
        lines.push("🎉 You have no pending tasks! Would you like to create a new task for your personal queue?");
      }

      return { text: lines.join("\n"), proposedAction: null };
    }

    // Leader / Admin priorities
    lines.push(`### 🎯 Workspace Priorities (${role})`);
    if (reviewTasks.length > 0) {
      lines.push(`**📬 Submissions Awaiting Approval (${reviewTasks.length}):**`);
      for (const t of reviewTasks.slice(0, 3)) {
        lines.push(`• **${t.title}** awaiting your review`);
      }
      lines.push("");
    }

    const urgentProj = activeProjects.filter(
      (p) => ["critical", "high"].includes((p.priority || "").toLowerCase()) || (p.deadline && new Date(p.deadline).getTime() < now),
    );
    if (urgentProj.length > 0) {
      lines.push("**⚡ High Priority Deliverables:**");
      for (const p of urgentProj.slice(0, 3)) {
        lines.push(`• **${p.name}** · ${p.completion_percentage ?? 0}% complete · Priority: ${p.priority || "Urgent"}`);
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
    const candidateTask = isMember
      ? myActiveTasks[0]
      : activeTasks[0];

    if (!candidateTask) {
      return {
        text: "There are no active tasks available to reschedule.",
        proposedAction: null,
      };
    }

    // Role check: Team members can only reschedule their own tasks
    if (isMember && candidateTask.assignee_id !== userProfileId) {
      return {
        text: "🔒 **Permission Notice**: As a Team Member, you can only reschedule tasks assigned directly to you.",
        proposedAction: null,
      };
    }

    const newDueDate = new Date(now + 7 * 86400000).toISOString().slice(0, 10);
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
  if (lowerQuery.includes("workload") || lowerQuery.includes("capacity") || lowerQuery.includes("who has")) {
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
        countsByUser.set(t.assignee_id, (countsByUser.get(t.assignee_id) || 0) + 1);
      }
    }

    for (const user of allUsers) {
      const taskCount = countsByUser.get(user.id) || 0;
      const statusIndicator = taskCount >= 5 ? "🔴 Heavy" : taskCount >= 2 ? "🟡 Normal" : "🟢 Available";
      lines.push(`• **${user.name}** (${user.role || "Member"}): **${taskCount} active tasks** — ${statusIndicator}`);
    }

    return { text: lines.join("\n"), proposedAction: null };
  }

  // 8. INTENT: Specific Project Status
  const matchedProj = allProjects.find(
    (p) => lowerQuery.includes(p.name.toLowerCase()) || (p.code && lowerQuery.includes(p.code.toLowerCase())),
  );

  if (matchedProj) {
    const projTasks = allTasks.filter((t) => t.project_id === matchedProj.id);
    const completedT = projTasks.filter((t) => ["completed", "closed"].includes((t.status || "").toLowerCase()));
    const lines: string[] = [];
    lines.push(`### 📁 Project: ${matchedProj.name} (${matchedProj.code || "Code"})`);
    lines.push(`• **Status**: ${matchedProj.status.toUpperCase()}`);
    lines.push(`• **Progress**: ${matchedProj.completion_percentage ?? 0}% completed`);
    lines.push(`• **Tasks**: ${completedT.length}/${projTasks.length} tasks completed`);

    if (projTasks.length > 0) {
      lines.push("\n**Active Deliverables:**");
      for (const t of projTasks.filter((t) => !["completed", "closed"].includes((t.status || "").toLowerCase())).slice(0, 4)) {
        lines.push(`- [ ] ${t.title} (${t.status})`);
      }
    }

    return { text: lines.join("\n"), proposedAction: null };
  }

  // 9. Default Workspace Status
  const lines: string[] = [];
  lines.push(`### 🤖 Red Shadow Studio Coordinator (${role})`);
  lines.push(`Hello ${userName}. All workspace project and task data is synchronized in real-time.\n`);

  if (isMember) {
    lines.push(`You currently have **${myActiveTasks.length} active tasks** and **${userProjects.length} projects** assigned.`);
    lines.push("You can chat with me to:");
    lines.push("• *\"What tasks should I prioritize today?\"*");
    lines.push("• *\"I worked on design review, please add task\"*");
    lines.push("• *\"Show my upcoming deadlines\"*");
  } else {
    lines.push(`You have **${activeProjects.length} active projects** and **${activeTasks.length} active tasks** in your studio.`);
    lines.push("You can chat with me to:");
    lines.push("• *\"What tasks should I prioritize today?\"*");
    lines.push("• *\"Assign new task to team member\"*");
    lines.push("• *\"Analyze team workload\"*");
    lines.push("• *\"Plan work for next week\"*");
  }

  return { text: lines.join("\n"), proposedAction: null };
}
