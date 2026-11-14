import assert from "node:assert/strict";
import { parseTaskMessage } from "../lib/task-message-parser.ts";

const mockUsers = [
  { id: "user-dani", name: "Daniyal Khan", email: "dani@example.com" },
  { id: "user-alex", name: "Alex Rivera", email: "alex@example.com" },
  { id: "user-sarah", name: "Sarah Chen", email: "sarah@example.com" },
];

const mockProjects = [
  { id: "proj-nike", name: "Nike Sneaker Design", code: "NIKE-01" },
  { id: "proj-alpha", name: "Project Alpha", code: "ALPHA" },
  { id: "proj-web", name: "Studio Website", code: "WEB-2026" },
];

const context = {
  users: mockUsers,
  projects: mockProjects,
  currentUserId: "user-leader",
  currentUserName: "Lead Manager",
  currentUserRole: "Admin",
};

// Scenario 1: "Dani: working on 3D render for Nike due tomorrow"
const res1 = parseTaskMessage("Dani: working on 3D render for Nike due tomorrow", context);
assert.equal(res1.assigneeId, "user-dani");
assert.equal(res1.projectName, "Nike Sneaker Design");
assert.match(res1.title, /3D Render/i);
assert.equal(res1.dueDateLabel, "Tomorrow");
assert.equal(res1.priority, "normal");

// Scenario 2: "i am working on feasibility report - urgent"
const res2 = parseTaskMessage("i am working on feasibility report - urgent", context);
assert.equal(res2.assigneeId, "user-leader");
assert.match(res2.title, /Feasibility Report/i);
assert.equal(res2.priority, "critical");

// Scenario 3: "Alex is working on animation for Studio Website due Friday"
const res3 = parseTaskMessage("Alex is working on animation for Studio Website due Friday", context);
assert.equal(res3.assigneeId, "user-alex");
assert.equal(res3.projectName, "Studio Website");
assert.match(res3.title, /Animation/i);
assert.equal(res3.dueDateLabel, "Friday");

// Scenario 4: "From Sarah: DFM analysis for Project Alpha"
const res4 = parseTaskMessage("From Sarah: DFM analysis for Project Alpha", context);
assert.equal(res4.assigneeId, "user-sarah");
assert.equal(res4.projectName, "Project Alpha");
assert.match(res4.title, /DFM Analysis/i);

// Scenario 5: "Dani is working on render"
const res5 = parseTaskMessage("Dani is working on render", context);
assert.equal(res5.assigneeId, "user-dani");
assert.match(res5.title, /Render/i);

// Scenario 6: "working on technical design for Studio Website due today - asap"
const res6 = parseTaskMessage("working on technical design for Studio Website due today - asap", context);
assert.equal(res6.assigneeId, "user-leader");
assert.equal(res6.projectName, "Studio Website");
assert.match(res6.title, /Technical Design/i);
assert.equal(res6.dueDateLabel, "Today");
assert.equal(res6.priority, "critical");

console.log("Task message parser tests passed successfully!");
