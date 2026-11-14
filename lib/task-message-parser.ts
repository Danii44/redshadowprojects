export interface ParsedTaskResult {
  title: string;
  projectId: string | null;
  projectName: string | null;
  assigneeId: string | null;
  assigneeName: string;
  dueAt: string | null;
  dueDateLabel: string | null;
  priority: "normal" | "high" | "critical";
  rawMessage: string;
}

export interface ParserUser {
  id: string;
  name: string;
  role?: string | null;
  email?: string | null;
}

export interface ParserProject {
  id: string;
  name: string;
  code?: string | null;
}

interface ParserContext {
  users?: ParserUser[];
  projects?: ParserProject[];
  currentUserId?: string | null;
  currentUserName?: string;
  currentUserRole?: string;
}

/**
 * Calculates next date for a weekday (0 = Sun, 1 = Mon, ..., 5 = Fri, 6 = Sat)
 */
function getNextWeekday(dayOfWeek: number): Date {
  const date = new Date();
  const currentDay = date.getDay();
  let distance = dayOfWeek - currentDay;
  if (distance <= 0) {
    distance += 7;
  }
  date.setDate(date.getDate() + distance);
  date.setHours(17, 0, 0, 0);
  return date;
}

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

/**
 * Intelligent Natural Language Message-to-Task Parser.
 * Parses casual messages like:
 * - "Dani: working on 3D render for Nike due tomorrow"
 * - "i am working on feasibility report"
 * - "Alex is working on animation - urgent"
 * - "From Sarah: DFM analysis for Project Alpha due Friday"
 */
export function parseTaskMessage(
  rawMessage: string,
  context: ParserContext = {},
): ParsedTaskResult {
  const original = (rawMessage || "").trim();
  let workingText = original;

  const users = context.users || [];
  const projects = context.projects || [];
  const currentUserId = context.currentUserId || null;
  const currentUserName = context.currentUserName || "You";

  // 1. Detect Priority
  let priority: "normal" | "high" | "critical" = "normal";
  if (/\b(urgent|critical|asap|emergency|rush)\b/i.test(workingText)) {
    priority = "critical";
    workingText = workingText.replace(/\b(urgent|critical|asap|emergency|rush)\b/gi, "");
  } else if (/\b(high priority|important|high prio)\b/i.test(workingText)) {
    priority = "high";
    workingText = workingText.replace(/\b(high priority|important|high prio)\b/gi, "");
  }

  // 2. Detect Due Date
  let dueAt: string | null = null;
  let dueDateLabel: string | null = null;

  const todayMatch = /\b(due\s+)?(today|eod|tonight|by\s+today)\b/i.exec(workingText);
  const tomorrowMatch = /\b(due\s+)?(tomorrow|by\s+tomorrow)\b/i.exec(workingText);
  const inDaysMatch = /\b(due\s+in|in)\s+(\d+)\s+days?\b/i.exec(workingText);
  const isoDateMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(workingText);

  if (todayMatch) {
    const d = new Date();
    d.setHours(18, 0, 0, 0);
    dueAt = d.toISOString();
    dueDateLabel = "Today";
    workingText = workingText.replace(todayMatch[0], "");
  } else if (tomorrowMatch) {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(17, 0, 0, 0);
    dueAt = d.toISOString();
    dueDateLabel = "Tomorrow";
    workingText = workingText.replace(tomorrowMatch[0], "");
  } else if (inDaysMatch) {
    const count = parseInt(inDaysMatch[2], 10);
    const d = new Date();
    d.setDate(d.getDate() + count);
    d.setHours(17, 0, 0, 0);
    dueAt = d.toISOString();
    dueDateLabel = `In ${count} days`;
    workingText = workingText.replace(inDaysMatch[0], "");
  } else if (isoDateMatch) {
    const d = new Date(isoDateMatch[1] + "T17:00:00");
    dueAt = d.toISOString();
    dueDateLabel = isoDateMatch[1];
    workingText = workingText.replace(isoDateMatch[0], "");
  } else {
    // Check weekday mentions (e.g. "due friday", "by monday")
    for (const [dayName, dayNum] of Object.entries(WEEKDAYS)) {
      const dayRegex = new RegExp(`\\b(due\\s+|by\\s+|on\\s+)?${dayName}\\b`, "i");
      const match = dayRegex.exec(workingText);
      if (match) {
        const d = getNextWeekday(dayNum);
        dueAt = d.toISOString();
        dueDateLabel = dayName.charAt(0).toUpperCase() + dayName.slice(1);
        workingText = workingText.replace(match[0], "");
        break;
      }
    }
  }

  // 3. Detect Assignee
  let matchedUser: ParserUser | null = null;

  // First, check for prefix patterns: "From Dani:", "Dani:", "[Dani]", "Dani -"
  const prefixMatch = /^(?:from\s+)?([A-Za-z0-9_ -]+?)\s*[:\-\]]\s*/i.exec(workingText);
  if (prefixMatch) {
    const candidateName = prefixMatch[1].replace(/^\[/, "").trim().toLowerCase();
    matchedUser = users.find((u) => {
      const uName = (u.name || "").toLowerCase();
      const first = uName.split(" ")[0];
      return (
        uName === candidateName ||
        first === candidateName ||
        candidateName.includes(uName) ||
        (candidateName.length >= 3 && first.startsWith(candidateName)) ||
        (first.length >= 3 && candidateName.startsWith(first))
      );
    }) || null;

    if (matchedUser) {
      workingText = workingText.slice(prefixMatch[0].length);
    }
  }

  // Check if someone is named in sentence: "<Name> is working on", "<Name> working on"
  if (!matchedUser) {
    for (const u of users) {
      const fullName = (u.name || "").toLowerCase();
      const firstName = fullName.split(" ")[0];
      if (!firstName || firstName.length < 2) continue;

      const shortFirst = firstName.length > 4 ? firstName.slice(0, 4) : "";
      const nameVariants = [fullName, firstName, shortFirst].filter(Boolean).map(escapeRegex).join("|");

      const nameRegex = new RegExp(
        `\\b(?:(?:from\\s+)?(${nameVariants})\\s+(?:is\\s+)?(?:working\\s+on|doing|started|working)|(?:assign\\s+to\\s+(${nameVariants})))\\b`,
        "i",
      );
      const match = nameRegex.exec(workingText);
      if (match) {
        matchedUser = u;
        workingText = workingText.replace(match[0], "");
        break;
      }
    }
  }

  // First-person check: "I am working on", "I'm working on", "working on"
  const isFirstPerson = /\b(i\s+am|i'm|i\s+have|i\s+started|i\s+did)\s+(working\s+on|doing)?\b/i.test(workingText);
  const isWorkingOnStart = /^(working\s+on|doing|started)\b/i.test(workingText.trim());

  let assigneeId = currentUserId;
  let assigneeName = currentUserName;

  if (matchedUser) {
    assigneeId = matchedUser.id;
    assigneeName = matchedUser.name;
  } else if (isFirstPerson || isWorkingOnStart) {
    assigneeId = currentUserId;
    assigneeName = currentUserName;
  }

  // 4. Detect Project
  let matchedProject: ParserProject | null = null;
  // Sort projects longest name first to avoid false partial matches
  const sortedProjects = [...projects].sort((a, b) => (b.name?.length || 0) - (a.name?.length || 0));

  for (const proj of sortedProjects) {
    if (!proj.name || proj.name.length < 2) continue;
    const pName = proj.name.toLowerCase();
    const pCode = (proj.code || "").toLowerCase();
    const firstWord = pName.split(" ")[0];

    // Build project aliases to match
    const projectAliases = [pName];
    if (pCode) projectAliases.push(pCode);
    if (firstWord && firstWord.length >= 3 && !["the", "new", "all", "our", "for", "and"].includes(firstWord)) {
      projectAliases.push(firstWord);
    }
    const aliasPattern = projectAliases.map(escapeRegex).join("|");

    // Check "for <Project>", "on <Project>", "in <Project>", "project <Project>"
    const projRegex = new RegExp(
      `\\b(?:for(?:\\s+project)?|on(?:\\s+project)?|in(?:\\s+project)?|project)\\s+["']?(${aliasPattern})["']?\\b`,
      "i",
    );
    const m = projRegex.exec(workingText);
    if (m) {
      matchedProject = proj;
      workingText = workingText.replace(m[0], "");
      break;
    }

    // Direct mention of full project name or code
    if (pName.length >= 4 && new RegExp(`\\b${escapeRegex(pName)}\\b`, "i").test(workingText)) {
      matchedProject = proj;
      workingText = workingText.replace(new RegExp(`\\b${escapeRegex(pName)}\\b`, "gi"), "");
      break;
    }
    if (pCode && new RegExp(`\\b${escapeRegex(pCode)}\\b`, "i").test(workingText)) {
      matchedProject = proj;
      workingText = workingText.replace(new RegExp(`\\b${escapeRegex(pCode)}\\b`, "gi"), "");
      break;
    }
  }

  // 5. Clean up Task Title
  let cleanTitle = workingText
    // Remove leftover conversational verbs
    .replace(/\b(i\s+am|i'm|he\s+is|she\s+is|they\s+are)\b/gi, "")
    .replace(/\b(working\s+on|worked\s+on|doing|started\s+working\s+on|started)\b/gi, "")
    .replace(/\b(new\s+task|task\s*:?|deliverable\s*:?)\b/gi, "")
    .replace(/\b(please\s+add|add\s+task|create\s+task)\b/gi, "")
    .replace(/\b(for\s+project|for|project)\b/gi, "")
    .replace(/\b(due|deadline|by)\b/gi, "")
    .replace(/[\[\]\(\)\{\}:;,\-\/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // If title was stripped too much, fallback gracefully
  if (!cleanTitle || cleanTitle.length < 2) {
    cleanTitle = original.replace(/^(from\s+)?[\w\s]+[:\-]/i, "").trim() || "General Work";
  }

  // Capitalize title
  cleanTitle = cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1);

  return {
    title: cleanTitle,
    projectId: matchedProject?.id || null,
    projectName: matchedProject?.name || null,
    assigneeId,
    assigneeName,
    dueAt,
    dueDateLabel,
    priority,
    rawMessage: original,
  };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
