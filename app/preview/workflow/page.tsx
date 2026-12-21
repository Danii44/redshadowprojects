"use client";
import { NotificationsView } from "@/components/views/notifications-view";
import {
  ProjectReviews,
  type ReviewLink,
} from "@/components/views/project-reviews";
import { useState } from "react";
import { Bell, Check, MessageCircle, RotateCcw } from "lucide-react";
import { Messenger, type DirectMessage } from "@/components/messenger";
import {
  RevisionsView,
  type Decision,
  type ReviewTarget,
} from "@/components/views/revisions-view";
import { parseTaskMessage } from "@/lib/task-message-parser";
import type { Role, Task, Project, Notification } from "@/lib/types";

const people = [
  { id: "lead", name: "Sara Ali", role: "Project Leader" },
  { id: "member", name: "Zain Khan", role: "Team Member" },
  { id: "admin", name: "Noor Malik", role: "Admin" },
] as const;
const seedProjects = [
  {
    id: "p1",
    code: "RS-042",
    name: "Portable speaker housing",
    status: "in_review",
    leader_id: "lead",
    leader: "Sara Ali",
    phase: "Prototype",
  },
] as Project[];
const seedTasks = [
  {
    id: "t1",
    project_id: "p1",
    title: "Check the speaker grille clearance",
    assignee_id: "member",
    owner: "Zain Khan",
    status: "in_review",
    state: "In Review",
  },
  {
    id: "t2",
    project_id: "p1",
    title: "Update mounting hole dimensions",
    assignee_id: "member",
    owner: "Zain Khan",
    status: "in_revision",
    state: "In Revision",
    review_note: "Include the new hole spacing on the PDF drawing.",
  },
  {
    id: "t3",
    project_id: "p1",
    title: "Verify final assembly drawings",
    assignee_id: "lead",
    owner: "Sara Ali",
    status: "in_review",
    state: "In Review",
  },
] as Task[];

export default function WorkflowPreview() {
  const [identity, setIdentity] = useState(0);
  const { id: me, name, role } = people[identity];
  const [tasks, setTasks] = useState(seedTasks);
  const [projects, setProjects] = useState(seedProjects);
  const [scope, setScope] = useState<ReviewLink | null>(null);
  function openReviews(link: ReviewLink) {
    setScope(link);
    setInfo("");
    setPanel("Reviews");
    window.scrollTo(0, 0);
  }
  const [alerts, setAlerts] = useState<Notification[]>([
    {
      id: "seed",
      entity_type: "message",
      entity_id: "member",
      user_id: "lead",
      type: "direct_message",
      title: "New message from Zain Khan",
      severity: "information",
      created_at: "2026-12-18T09:15:00Z",
    },
  ]);
  const [open, setOpen] = useState(false);
  const [peer, setPeer] = useState("");
  const [panel, setPanel] = useState("Reviews");
  const [info, setInfo] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState<DirectMessage[]>([
    {
      id: "msg",
      sender_id: "member",
      recipient_id: "lead",
      body: "The grille drawing is ready. Can you check the clearance?",
      created_at: "2026-12-18T09:15:00Z",
      read_at: null,
    },
  ]);
  const scoped = tasks.filter(
    (t) =>
      role === "Admin" ||
      t.assignee_id === me ||
      (role === "Project Leader" && !!t.project_id),
  );
  const unread = alerts.filter((a) => a.user_id === me && !a.read_at);
  function alertUser(
    user_id: string,
    title: string,
    entity_type: string,
    entity_id: string,
  ) {
    if (user_id === me) return;
    const row = {
      user_id,
      title,
      entity_type,
      entity_id,
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      type: "demo",
      severity: "information",
    };
    setAlerts((old) => [row, ...old]);
  }
  function message(id: string) {
    setPeer(id);
    setOpen(true);
    read(id);
  }
  function read(id: string) {
    const now = new Date().toISOString();
    setMessages((items) =>
      items.map((m) =>
        m.recipient_id === me && m.sender_id === id
          ? { ...m, read_at: now }
          : m,
      ),
    );
    setAlerts((items) =>
      items.map((a) =>
        a.user_id === me && a.entity_type === "message" && a.entity_id === id
          ? { ...a, read_at: now }
          : a,
      ),
    );
  }
  const peers = people
    .filter((p) => p.id !== me)
    .map((p) => {
      const thread = messages.filter(
        (m) =>
          (m.sender_id === p.id && m.recipient_id === me) ||
          (m.recipient_id === p.id && m.sender_id === me),
      );
      return {
        peer: p.id,
        name: p.name,
        latest: thread.at(-1)?.body ?? null,
        sent_at: thread.at(-1)?.created_at ?? null,
        unread: thread.filter((m) => m.recipient_id === me && !m.read_at)
          .length,
      };
    })
    .sort((a, b) => (b.sent_at ?? "").localeCompare(a.sent_at ?? ""));
  async function decide(target: ReviewTarget, d: Decision, note: string) {
    const title = target.kind === "task" ? target.item.title : target.item.name;
    const text =
      title + " · " + d.replaceAll("_", " ") + (note ? " · " + note : "");
    if (target.kind === "task") {
      const status =
        d === "approved"
          ? "completed"
          : d === "submitted"
            ? "in_review"
            : "in_revision";
      setTasks((all) =>
        all.map((t) =>
          t.id === target.item.id
            ? {
                ...t,
                status,
                state: status.replaceAll("_", " "),
                review_note: d === "changes_requested" ? note : t.review_note,
                submission_note: d === "submitted" ? note : t.submission_note,
              }
            : t,
        ),
      );
      const recipients =
        d === "submitted" ? ["lead", "admin"] : [target.item.assignee_id!];
      recipients.forEach((id) => alertUser(id, text, "task", target.item.id));
    } else {
      setProjects((all) =>
        all.map((p) =>
          p.id !== target.item.id
            ? p
            : {
                ...p,
                status:
                  d === "approved"
                    ? "in_progress"
                    : d === "submitted"
                      ? "in_review"
                      : "revisions",
                revisions: [
                  {
                    id: "r1",
                    number: 1,
                    state: d,
                    notes: [
                      p.revisions?.[0]?.notes,
                      note
                        ? (d === "submitted" ? "Update: " : "Feedback: ") + note
                        : "",
                    ]
                      .filter(Boolean)
                      .join("\n"),
                    submitted_by:
                      d === "submitted" ? me : p.revisions?.[0]?.submitted_by,
                    project_id: p.id,
                    phase_id: "",
                  },
                ],
              },
        ),
      );
      people.forEach((p) => alertUser(p.id, text, "project", target.item.id));
    }
    setInfo(text);
    return true;
  }
  const parsed = /^(task banao|task bana do|add task|create task)\s+/i.test(
    query,
  )
    ? parseTaskMessage(
        query
          .replace(/^(task banao|task bana do|add task|create task)\s+/i, "")
          .replace(/\bkal\b/gi, "tomorrow"),
        { currentUserId: me, currentUserName: name, currentUserRole: role },
      )
    : null;
  const btn =
    "inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold hover:bg-subtle aria-pressed:bg-primary aria-pressed:text-primary-foreground";
  return (
    <main className="min-h-dvh bg-background px-4 py-6 text-foreground sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-primary">
              Red Shadow · Workflow preview
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Sample team only. Switch roles to test handoffs. Reload to reset.
            </p>
          </div>
          <div className="flex min-w-0 gap-2">
            <select
              aria-label="Preview role"
              className={btn + " min-w-0"}
              value={identity}
              onChange={(e) => {
                setScope(null);
                setNotes({});
                setIdentity(Number(e.target.value));
                setPanel("Reviews");
                setPeer("");
                setOpen(false);
                setInfo("");
                setQuery("");
              }}
            >
              {people.map((p, i) => (
                <option value={i} key={p.id}>
                  {p.name} · {p.role}
                </option>
              ))}
            </select>
            <button
              className={btn}
              onClick={() => location.reload()}
              aria-label="Reset sample workspace"
            >
              <RotateCcw size={16} />
            </button>
          </div>
        </header>
        <nav className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
          {[
            "Reviews",
            "Projects",
            "My work",
            "Team",
            "Notifications",
            "Assistant",
          ].map((tab) => (
            <button
              className={btn + " justify-center max-sm:px-1 max-sm:text-xs"}
              aria-pressed={panel === tab}
              aria-label={
                tab === "Notifications"
                  ? "Notifications · " + unread.length
                  : tab
              }
              key={tab}
              onClick={() => {
                setScope(null);
                setPanel(tab);
                setOpen(false);
                setInfo("");
              }}
            >
              {tab === "Notifications" && (
                <Bell className="hidden sm:block" size={15} />
              )}
              {tab === "Notifications" ? (
                <>
                  <span className="hidden min-[361px]:inline">
                    Notifications
                  </span>
                  <span className="min-[361px]:hidden">Alerts</span>
                </>
              ) : (
                tab
              )}
              {tab === "Notifications" && " · " + unread.length}
            </button>
          ))}
        </nav>
        {info && (
          <p
            role="status"
            className="rounded-xl bg-subtle p-4 text-sm [overflow-wrap:anywhere]"
          >
            {info}
          </p>
        )}
        {panel === "Reviews" && (
          <RevisionsView
            scope={scope}
            key={
              me +
              (scope?.taskId ?? scope?.projectId ?? "") +
              (scope?.tab ?? "")
            }
            role={role as Role}
            profileId={me}
            tasks={scoped}
            projects={projects}
            decide={decide}
            onTask={(t) =>
              setInfo(
                t.title +
                  " · " +
                  t.owner +
                  " · " +
                  t.status.replaceAll("_", " "),
              )
            }
            onProject={() => {
              setInfo("");
              setPanel("Projects");
            }}
            onMessage={message}
          />
        )}
        {panel === "Team" &&
          people.map((p) => (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4"
              key={p.id}
            >
              <div>
                <b>{p.name}</b>
                <p className="text-xs text-muted-foreground">{p.role}</p>
              </div>
              {p.id !== me && (
                <button className={btn} onClick={() => message(p.id)}>
                  <MessageCircle size={16} />
                  Message
                </button>
              )}
            </div>
          ))}
        {panel === "Projects" && (
          <div className="space-y-4 pb-24">
            {projects.map((project) => (
              <article
                className="space-y-4 rounded-2xl border border-border bg-card p-5"
                key={project.id}
              >
                <div>
                  <p className="text-xs font-medium text-muted-foreground">
                    {project.code} · {project.leader}
                  </p>
                  <h1 className="text-xl font-semibold">{project.name}</h1>
                  <p className="text-sm capitalize text-muted-foreground">
                    {project.status?.replaceAll("_", " ")}
                  </p>
                </div>
                <ProjectReviews
                  project={project}
                  tasks={scoped}
                  open={openReviews}
                />
                <h2 className="font-semibold">Project tasks</h2>
                {scoped
                  .filter((t) => t.project_id === project.id)
                  .map((t) => (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-sm"
                    >
                      <div>
                        <b>{t.title}</b>
                        <p className="text-muted-foreground">
                          {t.owner} · {t.status.replaceAll("_", " ")}
                        </p>
                      </div>
                      {["in_review", "in_revision"].includes(t.status) && (
                        <button
                          className={btn}
                          onClick={() =>
                            openReviews({
                              projectId: project.id,
                              taskId: t.id,
                              tab: "task",
                            })
                          }
                        >
                          Review & feedback
                        </button>
                      )}
                    </div>
                  ))}
              </article>
            ))}
          </div>
        )}
        {panel === "Notifications" && (
          <NotificationsView
            localOnly
            notifications={alerts.filter((a) => a.user_id === me)}
            setNotifications={(action) =>
              setAlerts((prev) => {
                const own = prev.filter((a) => a.user_id === me);
                const next =
                  typeof action === "function" ? action(own) : action;
                return [...next, ...prev.filter((a) => a.user_id !== me)];
              })
            }
            notify={setInfo}
            onOpen={(kind, id) => {
              if (kind === "message") return message(id);
              const task = scoped.find((t) => t.id === id);
              if (
                kind === "task" &&
                task &&
                ["in_review", "in_revision"].includes(task.status)
              )
                return openReviews({
                  tab: "task",
                  projectId: task.project_id ?? "",
                  taskId: id,
                });
              if (
                kind === "project" &&
                projects.some(
                  (p) =>
                    p.id === id &&
                    ["revisions", "in_review"].includes(p.status ?? ""),
                )
              )
                return openReviews({ projectId: id, tab: "project" });
              setInfo("");
              setPanel("Projects");
            }}
          />
        )}
        {panel === "My work" && (
          <div className="space-y-3 pb-24">
            {!scoped.some((t) => t.assignee_id === me) && (
              <p>No personal tasks. Check Reviews for team submissions.</p>
            )}
            {scoped
              .filter((t) => t.assignee_id === me)
              .map((t) => (
                <article
                  className="space-y-3 rounded-xl border border-border bg-card p-4"
                  key={t.id}
                >
                  <b>{t.title}</b>
                  <p>
                    {t.status.replaceAll("_", " ")} · {t.review_note}
                  </p>
                  {t.status === "in_revision" && (
                    <>
                      <input
                        className="w-full rounded-lg border border-border p-3"
                        placeholder="What changed?"
                        aria-label="Progress update"
                        value={notes[t.id] ?? ""}
                        onChange={(e) =>
                          setNotes({ ...notes, [t.id]: e.target.value })
                        }
                      />
                      <button
                        className={btn}
                        onClick={() =>
                          void decide(
                            { kind: "task", item: t },
                            "submitted",
                            notes[t.id] ?? "",
                          )
                        }
                      >
                        Resubmit for review
                      </button>
                    </>
                  )}
                </article>
              ))}
          </div>
        )}
        {panel === "Assistant" && (
          <div className="mx-auto max-w-xl space-y-4 rounded-2xl border border-border bg-card p-6">
            <h2 className="text-lg font-bold">Studio assistant</h2>
            <p className="text-sm">
              Try “mere tasks” or “task banao check drawing kal”. Preview
              actions only affect this sample.
            </p>
            <input
              className="w-full rounded-xl border border-border p-3"
              value={query}
              aria-label="Ask assistant"
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask about work…"
            />
            {parsed ? (
              <>
                <p>
                  {parsed.title} · {name} ·{" "}
                  {parsed.dueDateLabel || "No deadline"}
                </p>
                <button
                  className={btn}
                  onClick={() => {
                    setTasks([
                      ...tasks,
                      {
                        id: crypto.randomUUID(),
                        assignee_id: me,
                        title: parsed.title,
                        owner: name,
                        status: "in_progress",
                        state: "In Progress",
                        due_at: parsed.dueAt,
                      } as Task,
                    ]);
                    setPanel("My work");
                    setQuery("");
                  }}
                >
                  <Check size={16} />
                  Confirm personal task
                </button>
              </>
            ) : (
              query &&
              scoped
                .filter((t) => t.assignee_id === me)
                .map((t) => (
                  <p key={t.id}>
                    {t.title} · {t.status}
                  </p>
                ))
            )}
          </div>
        )}
      </div>
      <Messenger
        key={me}
        me={me}
        open={open}
        toggle={setOpen}
        peer={peer}
        select={setPeer}
        onAI={() => {
          setPanel("Assistant");
          setOpen(false);
        }}
        preview={{
          peers,
          messages,
          read,
          send: (to, body) => {
            setMessages((items) => [
              ...items,
              {
                id: crypto.randomUUID(),
                body,
                sender_id: me,
                recipient_id: to,
                created_at: new Date().toISOString(),
                read_at: null,
              },
            ]);
            alertUser(to, "New message from " + name, "message", me);
          },
        }}
      />
    </main>
  );
}
