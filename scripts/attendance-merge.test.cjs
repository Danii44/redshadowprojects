// One-row-per-day rule for a person's own attendance.
/* eslint-disable @typescript-eslint/no-require-imports -- standalone CommonJS test */
const fs = require("node:fs");
const assert = require("node:assert/strict");
const ts = require("typescript");

const mod = { exports: {} };
new Function("exports", "module", ts.transpileModule(fs.readFileSync("lib/attendance-merge.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(mod.exports, mod);
const { mergeAttendance } = mod.exports;

const at = (d, t) => `${d}T${t}:00+05:00`;
const office = (d, extra) => ({ work_date: d, status: "present", work_location: "office", check_in_at: at(d, "11:00"), check_out_at: at(d, "20:00"), late_minutes: 0, total_work_minutes: 540, ...extra });
const portal = (d, extra) => ({ work_date: d, mode: "office", check_in_at: at(d, "11:20"), check_out_at: at(d, "19:50"), done_today: "report", ...extra });
const none = { check_in_at: null, check_out_at: null, total_work_minutes: null };
const one = (o, p) => {
  const days = mergeAttendance(o, p);
  assert.equal(days.length, 1, "one row per day");
  return days[0];
};
const D = "2027-01-04";

let r = one([office(D, { status: "late", late_minutes: 15 })], [portal(D)]);
assert.deepEqual([r.source, r.status, r.inAt, r.outAt, r.minutes, r.lateMinutes, r.report], ["machine", "late", at(D, "11:00"), at(D, "20:00"), 540, 15, "report"], "machine times win, report kept");

r = one([office(D, { check_out_at: null, total_work_minutes: null })], [portal(D)]);
assert.deepEqual([r.source, r.inAt, r.outAt, r.minutes], ["both", at(D, "11:00"), at(D, "19:50"), 530], "portal check-out fills a gap");

r = one([], [portal(D, { mode: "home" })]);
assert.deepEqual([r.source, r.where, r.minutes, r.note], ["portal", "home", 510, null], "work from home");

r = one([office(D, { status: "absent", ...none })], [portal(D, { mode: "home" })]);
assert.deepEqual([r.status, r.note], ["present", null], "absent on the machine is expected at home");

r = one([office(D, { status: "absent", ...none })], [portal(D)]);
assert.equal(r.note, "Office record: absent", "office check-in the machine did not see is flagged");

r = one([office(D, { status: "leave", ...none })], [portal(D, { mode: "field" })]);
assert.equal(r.note, "Office record: leave");

r = one([office(D, { status: "holiday", ...none })], []);
assert.deepEqual([r.status, r.where, r.inAt, r.source], ["holiday", null, null, "machine"]);

assert.deepEqual(mergeAttendance([office("2027-01-02")], [portal(D)]).map((d) => d.date), [D, "2027-01-02"], "newest first");
console.log("PASS one attendance row per day");
