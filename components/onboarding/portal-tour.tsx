"use client";
// First-time portal tour (Danish, 28 Dec 2026).
// Opens once per person per browser (localStorage), different steps for admin / team lead / team member.
// A small "Portal guide" button (bottom-left) opens it again any time.
import { useEffect, useState } from "react";
import type { Role, View } from "@/lib/types";

type Step = { title: string; body: string[]; view?: View; button?: string };

const memberSteps: Step[] = [
  {
    title: "Welcome to Red Shadow Projects",
    body: [
      "This short guide shows how your work flows. It takes about one minute.",
      "You can open it again any time with the round “?” button at the bottom right (above the chat button).",
    ],
  },
  {
    title: "1. Start checklist",
    body: [
      "On your Dashboard a yellow card lists projects where you still have to confirm the start checklist.",
      "Answer 7 quick Yes/No questions: brief read, files open, requirements and deliverables clear, deadline known.",
      "Any “No” or question goes straight to your team lead. It never blocks your work.",
    ],
    view: "Dashboard",
    button: "Open Dashboard",
  },
  {
    title: "2. Your tasks",
    body: [
      "My Tasks shows everything assigned to you with its status: Open → In Progress → In Review → Completed.",
      "Open a task to see the details, the brief notes and the activity.",
    ],
    view: "My Tasks",
    button: "Open My Tasks",
  },
  {
    title: "3. Attendance + daily report",
    body: [
      "When you start, press Check in (Office / Home / Field) in the bar at the top of the page.",
      "When you finish, press Check out + daily report: what you did today, any blocker, plan for tomorrow.",
      "Blockers go to the admins straight away. Your check-ins and reports are under Attendance.",
    ],
    view: "Attendance",
    button: "Open Attendance",
  },
  {
    title: "4. Send for review",
    body: [
      "When the task is done, mark it done – it goes to “In Review” for your team lead.",
      "The lead approves it (Completed) or requests changes. Changes come back to you with a note; fix and resubmit.",
      "Project delivery to the client is done by the team lead, not by you.",
    ],
    view: "Revisions",
    button: "Open Reviews",
  },
];

const leadSteps: Step[] = [
  {
    title: "Welcome, team lead",
    body: [
      "This guide shows the full flow of a project from brief to delivery. About one minute.",
      "Open it again any time with the round “?” button at the bottom right (above the chat button).",
    ],
  },
  {
    title: "1. New project arrives",
    body: [
      "Each order arrives as a project with a brief zip in Cliq (tag “Brief v1”). A change round is “Brief v2, v3 …” in amber.",
      "Projects are split by department: Mechanical, Electrical / PCB, Render. Use the buttons above the status tabs.",
      "Milestone orders show “M2/3 · title · date”.",
    ],
    view: "Projects",
    button: "Open Projects",
  },
  {
    title: "2. Create tasks for your team",
    body: [
      "In Tasks, create one task per person with a due date. The team gets notified.",
      "Each designer confirms the start checklist; you see who is clear in the project's QA page.",
    ],
    view: "Tasks",
    button: "Open Tasks",
  },
  {
    title: "3. Review tasks",
    body: [
      "Finished tasks arrive as “In Review”. Open the task: Approve & complete, or Request changes with a note.",
      "A task in “Changes requested” can also be closed with Mark completed once it is fixed.",
      "Your own tasks in projects you lead you can complete directly.",
    ],
    view: "Revisions",
    button: "Open Reviews",
  },
  {
    title: "4. Deliver",
    body: [
      "Open Quality → your project. Fill the one-screen Delivery checklist (designer, 6 checks, what was done) and press Release for delivery.",
      "Then press Mark project Delivered. For milestone projects press Deliver milestone – the next milestone starts and the deadline moves.",
      "If something is missing, a red list tells you exactly what.",
    ],
    view: "Quality",
    button: "Open Quality",
  },
  {
    title: "5. Every morning",
    body: [
      "Check in at the top of the page when you start, and check out with the daily report when you finish. Attendance shows your own records.",
      "Check the Dashboard department cards (Active / Late / Due 7 days / Revisions), answer start-checklist questions and review tasks waiting for you.",
    ],
    view: "Attendance",
    button: "Open Attendance",
  },
];

const adminSteps: Step[] = [
  ...leadSteps.slice(0, 1).map((s) => ({ ...s, title: "Welcome, admin" })),
  ...leadSteps.slice(1).map((s) =>
    s.view === "Attendance"
      ? { ...s, body: ["Open Attendance: who checked in (office / home), hours, yesterday's daily reports and blockers, portal logins.", ...s.body.slice(1)] }
      : s,
  ),
  {
    title: "Admin extras",
    body: [
      "You can approve or complete any task, and deliver a project without the QA release (it is logged in the QA history).",
      "Completed orders are closed after the client completes them on Fiverr.",
    ],
  },
];

const key = (role: Role) => "rs_portal_tour_v1_" + role.replace(/\s+/g, "_").toLowerCase();

export function PortalTour({ role, onNavigate }: { role: Role; onNavigate: (view: View) => void }) {
  const steps = role === "Team Member" ? memberSteps : role === "Admin" ? adminSteps : leadSteps;
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);

  useEffect(() => {
    try {
      if (!window.localStorage.getItem(key(role))) {
        const t = window.setTimeout(() => {
          setI(0);
          setOpen(true);
        }, 1200);
        return () => window.clearTimeout(t);
      }
    } catch {
      /* storage unavailable: no auto tour */
    }
  }, [role]);

  const finish = () => {
    try {
      window.localStorage.setItem(key(role), new Date().toISOString());
    } catch {
      /* ignore */
    }
    setOpen(false);
  };
  const step = steps[Math.min(i, steps.length - 1)];

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setI(0);
          setOpen(true);
        }}
        // Small round "?" above the chat button (bottom-right). The old
        // bottom-left pill covered the account / sign-out button.
        className="fixed bottom-24 right-6 z-40 grid h-10 w-10 place-items-center rounded-full border border-border bg-card text-sm font-bold text-muted-foreground shadow-md hover:bg-hover"
        aria-label="Open the portal guide"
        title="Portal guide"
      >
        ?
      </button>
      {open && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Portal guide">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 text-foreground shadow-xl">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>
                Step {i + 1} of {steps.length}
              </span>
              <button type="button" onClick={finish} className="hover:text-foreground">
                Skip guide
              </button>
            </div>
            <h2 className="mt-2 text-lg font-bold">{step.title}</h2>
            <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-sm">
              {step.body.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <div className="mt-3 flex gap-1">
              {steps.map((_, n) => (
                <span key={n} className={`h-1.5 flex-1 rounded-full ${n <= i ? "bg-primary" : "bg-muted"}`} />
              ))}
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <div>
                {step.view && (
                  <button
                    type="button"
                    className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold hover:bg-hover"
                    onClick={() => onNavigate(step.view!)}
                  >
                    {step.button ?? "Open page"}
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                {i > 0 && (
                  <button type="button" className="rounded-full border border-border px-4 py-1.5 text-xs font-semibold hover:bg-hover" onClick={() => setI(i - 1)}>
                    Back
                  </button>
                )}
                {i < steps.length - 1 ? (
                  <button type="button" className="rounded-full bg-primary px-4 py-1.5 text-xs font-bold text-on-strong hover:bg-primary-hover" onClick={() => setI(i + 1)}>
                    Next
                  </button>
                ) : (
                  <button type="button" className="rounded-full bg-primary px-4 py-1.5 text-xs font-bold text-on-strong hover:bg-primary-hover" onClick={finish}>
                    Got it
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
