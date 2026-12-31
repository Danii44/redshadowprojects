// Night-shift row selection. Uses local time, like the browser does.
/* eslint-disable @typescript-eslint/no-require-imports -- standalone CommonJS test */
const fs = require("node:fs");
const assert = require("node:assert/strict");
const ts = require("typescript");

const mod = { exports: {} };
new Function("exports", "module", ts.transpileModule(fs.readFileSync("lib/attendance-shift.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(mod.exports, mod);
const { pickShiftRow } = mod.exports;

const at = (day, time) => new Date(`${day}T${time}:00`).toISOString();
const now = (day, time) => Date.parse(at(day, time));
const row = (day, inAt, outAt = null) => ({ work_date: day, check_in_at: inAt, check_out_at: outAt });
const D1 = "2027-01-04";
const D2 = "2027-01-05";

const night = row(D1, at(D1, "18:00"));
assert.equal(pickShiftRow([night], D1, now(D1, "23:00")), night, "same evening");
assert.equal(pickShiftRow([night], D2, now(D2, "03:00")), night, "after midnight the shift is still open");
const done = row(D1, at(D1, "18:00"), at(D2, "03:00"));
assert.equal(pickShiftRow([done], D2, now(D2, "03:05")), done, "just checked out: report stays visible");
assert.equal(pickShiftRow([done], D2, now(D2, "17:55")), null, "next shift asks to check in");

const forgotten = row(D1, at(D1, "11:00"));
assert.equal(pickShiftRow([forgotten], D2, now(D2, "11:00")), null, "forgotten day-shift check-out");
const daytime = row(D1, at(D1, "11:00"), at(D1, "20:00"));
assert.equal(pickShiftRow([daytime], D2, now(D2, "00:30")), null, "yesterday's finished day is not carried over");

const today = row(D2, at(D2, "11:00"));
assert.equal(pickShiftRow([forgotten, today], D2, now(D2, "11:05")), today, "today's row wins");
assert.equal(pickShiftRow([], D2, now(D2, "11:00")), null);
console.log("PASS night-shift attendance row selection");
