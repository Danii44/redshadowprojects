// Milestone projects are due when the current milestone is due. Made-up data only.
process.env.TZ = "Asia/Karachi";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import ts from "typescript";

const root = resolve(import.meta.dirname, "..");
const requirePackage = createRequire(import.meta.url);
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const output = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  cache.set(file, mod.exports);
  const localRequire = (name) => {
    if (!name.startsWith(".") && !name.startsWith("@/")) return requirePackage(name);
    const base = name.startsWith("@/") ? resolve(root, name.slice(2)) : resolve(file, "..", name);
    return load([`${base}.ts`, `${base}.tsx`].find(existsSync));
  };
  new Function("require", "module", "exports", output)(localRequire, mod, mod.exports);
  return mod.exports;
}
const { applyMilestoneDeadlines, withMilestoneDeadline } = load(resolve(root, "lib/milestone-deadline.ts"));
const data = load(resolve(root, "components/dashboard/data.ts"));

const project = (id, extra) => ({
  id, code: id, name: `Sample ${id}`, status: "in_progress", priority: "Normal",
  project_type: "fixed_deadline", deadline: "2030-01-05T12:00:00.000Z", ...extra,
});
const ms = (project_id, seq, status, due_date) => ({
  id: `${project_id}-${seq}`, project_id, seq, title: `M${seq}`, status, due_date, delivered_at: null,
});
const apply = (p, ...list) => applyMilestoneDeadlines([p], list)[0];
const now = new Date("2030-01-10T12:00:00+05:00").getTime();

// M1 delivered, M2 running: due on M2's date, so no longer overdue.
const running = apply(project("a"), ms("a", 2, "in_progress", "2030-01-20"), ms("a", 1, "delivered", "2030-01-05"));
assert.equal(running.deadline, "2030-01-20T12:00:00.000Z");
assert.equal(running.deadline_from_milestone, true);
assert.equal(data.daysLeft(running, now).label, "10d left");
assert.equal(data.attentionProjects([running], now).length, 0);

// Running milestone without a date after a delivery: the delivered date is not reused.
const undated = apply(project("b"), ms("b", 1, "delivered", "2030-01-05"), ms("b", 2, "in_progress", null));
assert.equal(undated.deadline, null);
assert.equal(undated.due, "No deadline");
assert.equal(data.daysLeft(undated, now).urgent, false);

// Delivered, next not started: no deadline, status untouched.
const between = apply(project("c"), ms("c", 1, "delivered", "2030-01-05"), ms("c", 2, "not_started", "2030-02-01"));
assert.equal(between.deadline, null);
assert.equal(between.status, "in_progress");
assert.equal(data.upcomingProjects([between], now).length, 0);
assert.equal(data.attentionProjects([between], now).length, 0);

// Running M1 is due before the whole project: M1's date counts.
const first = apply(project("d", { deadline: "2030-03-01T12:00:00.000Z" }), ms("d", 1, "in_progress", "2030-01-08"), ms("d", 2, "not_started", null));
assert.equal(data.daysLeft(first, now).label, "2d overdue");

// Left alone: no milestones, undated first milestone, cancelled only, delivered project, hourly.
for (const [p, ...list] of [
  [project("e")],
  [project("f"), ms("f", 1, "in_progress", null)],
  [project("g"), ms("g", 1, "cancelled", "2030-02-01")],
  [project("h", { status: "delivered" }), ms("h", 1, "delivered", "2030-01-05")],
  [project("i", { project_type: "hourly_ongoing" }), ms("i", 1, "in_progress", "2030-02-01")],
])
  assert.equal(apply(p, ...list), p);

// Priority order follows milestone dates; an open drawer copy picks up the live date.
const sorted = applyMilestoneDeadlines(
  [project("late", { deadline: "2030-01-12T12:00:00.000Z" }), project("soon", { deadline: "2030-06-01T12:00:00.000Z" })],
  [ms("soon", 1, "in_progress", "2030-01-11")],
).sort((x, y) => new Date(x.deadline) - new Date(y.deadline));
assert.deepEqual(sorted.map((p) => p.id), ["soon", "late"]);
assert.equal(withMilestoneDeadline(project("a"), [running]).deadline, running.deadline);

console.log("Milestone deadline tests passed.");
