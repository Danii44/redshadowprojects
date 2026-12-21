import { useState } from "react";
import {
  actions,
  checks,
  eligible,
  manages,
  pendingLog,
  lastReset,
  stages,
  validChecks,
  type Check,
  type Workspace,
  type QaAction,
  type Payload,
  type Sheet,
} from "@/lib/quality";
import type { Project } from "@/lib/types";
export function QualityForm({
  p,
  s,
  w,
  save,
  busy,
}: {
  p: Project;
  s: Sheet;
  w: Workspace;
  save: (a: QaAction, d: Payload) => Promise<boolean | undefined>;
  busy: boolean;
}) {
  const designers = eligible(p, w.tasks);
  if (s.designer_id) designers.add(s.designer_id);
  const [designer, setDesigner] = useState(
    s.designer_id ?? (designers.has(w.me) ? w.me : ""),
  );
  const [brief, setBrief] = useState(
    s.brief || p.requirements || p.description || "",
  );
  const [folder, setFolder] = useState(s.folder ?? "");
  const [note, setNote] = useState("");
  const [change, setChange] = useState("");
  const [values, setValues] = useState<Check[]>(() =>
    checks.map((_, i) => s.checks?.[i] ?? { answer: "", note: "" }),
  );
  const lead = manages(p, w);
  const pending = pendingLog(s);
  const cycle = lastReset(s);
  const name = (id?: string) =>
    w.people.find((u) => u.id === id)?.name ?? "Unassigned";

  const log = s.history.filter((e) => e.action === "log");
  const unfinished = w.tasks.filter(
    (t) =>
      t.project_id === p.id &&
      !["closed", "completed", "cancelled"].includes(t.status),
  );
  const revisionPending =
    p.status === "revisions" ||
    p.revisions?.some(
      (r) =>
        !["approved", "completed", "closed", "cancelled"].includes(r.state),
    );
  const closed = ["delivered", "closed", "cancelled"].includes(p.status ?? "");
  const active = lead && !closed;
  const edit = active && s.stage === "work";
  const setCheck = (i: number, field: keyof Check, value: string) =>
    setValues((old) =>
      old.map((item, j) => (i === j ? { ...item, [field]: value } : item)),
    );
  return (
    <article className="qa-sheet qa-stack">
      <div className="qa-line">
        <div>
          <small>
            {p.code} · {s.version ? "Record " + s.version : "New record"}
          </small>
          <h2>{p.name}</h2>
        </div>
        <button className="qa-btn qa-hide" onClick={() => window.print()}>
          Print report
        </button>
      </div>
      <div className="qa-info">
        {[
          [
            "Opened",
            p.created_at
              ? new Date(p.created_at).toLocaleDateString()
              : (p.start_date?.slice(0, 10) ?? "—"),
          ],
          ["Client", p.client || "Restricted or unset"],
          ["Due", p.deadline?.slice(0, 10) ?? "No fixed date"],
          ["Project owner", p.leader_id ? name(p.leader_id) : "Unassigned"],
          [
            "Assigned designers",
            w.people
              .filter((u) => designers.has(u.id))
              .map((u) => u.name)
              .join(", ") || "None assigned",
          ],
          ["QA status", stages[s.stage]],
        ].map(([label, v]) => (
          <div key={label}>
            <small>{label}</small>
            {v}
          </div>
        ))}
      </div>
      {!active && s.stage !== "released" && (
        <p className="qa-muted">
          {closed
            ? "Archived project"
            : "The assigned lead or operations lead completes this record."}
        </p>
      )}
      <section className="qa-panel qa-stack">
        <h3>1. Brief & ownership</h3>
        {active && s.stage === "brief" ? (
          <form
            className="qa-stack"
            onSubmit={(e) => {
              e.preventDefault();
              save("brief", {
                designer,
                brief: brief.trim(),
                folder: folder.trim(),
                note: name(designer),
              });
            }}
          >
            <label>
              Responsible designer
              <select
                required
                value={designer}
                onChange={(e) => setDesigner(e.target.value)}
              >
                <option value="">Choose an assigned designer</option>
                {w.people
                  .filter((u) => designers.has(u.id) || u.id === w.me)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Studio folder
              <input
                required
                maxLength={400}
                value={folder}
                placeholder="Folder path or link…"
                onChange={(e) => setFolder(e.target.value)}
              />
            </label>
            <label>
              Deliverables & client requirements
              <textarea
                required
                maxLength={4000}
                rows={4}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
              />
            </label>
            <button
              className="qa-btn qa-primary"
              disabled={busy || !brief.trim() || !folder.trim() || !designer}
            >
              Send brief to admins
            </button>
          </form>
        ) : (
          <>
            <p>Responsible designer · {name(s.designer_id)}</p>
            <p className="whitespace-pre-wrap">
              {s.brief || "Awaiting the opening brief."}
            </p>
            <p>Folder · {s.folder || "Pending"}</p>
          </>
        )}
      </section>
      <section className="qa-panel qa-stack">
        <h3>2. Revision & work log</h3>
        {p.revisions?.map((r) => (
          <p key={r.id}>
            R{r.number} · {r.state} · {r.notes || "No notes"}
          </p>
        ))}
        {!log.length && !p.revisions?.length && (
          <p className="qa-muted">No work entries yet.</p>
        )}
        {log.map((e, i) => {
          const result = s.history.find(
            (h) => h.action === "check" && Number(h.data.entry) === e.version,
          );
          return (
            <div key={e.version} className="qa-line">
              <div>
                <b>
                  #{i + 1} · {e.data.note}
                </b>
                <small>
                  {e.data.designerName && (
                    <>Designer {e.data.designerName} · </>
                  )}
                  Logged by {e.name} · {new Date(e.at).toLocaleDateString()}
                </small>
              </div>
              {result ? (
                <span>
                  {String(result.data.pass) === "true"
                    ? "Passed"
                    : "Changes needed"}{" "}
                  · {result.name}
                </span>
              ) : edit && e.version > cycle ? (
                <div className="flex gap-2">
                  <button
                    className="qa-btn"
                    disabled={busy}
                    onClick={() =>
                      save("check", { entry: e.version, pass: true })
                    }
                  >
                    Pass
                  </button>
                  <button
                    className="qa-btn"
                    disabled={busy}
                    onClick={() =>
                      save("check", { entry: e.version, pass: false })
                    }
                  >
                    Needs work
                  </button>
                </div>
              ) : (
                <span>Unchecked</span>
              )}
            </div>
          );
        })}
        {edit && (
          <div className="qa-line">
            <label className="grow">
              Work completed or revision made
              <input
                value={note}
                maxLength={1200}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <button
              className="qa-btn"
              disabled={!note.trim() || busy}
              onClick={async () => {
                if (await save("log", { note: note.trim() })) setNote("");
              }}
            >
              Add entry
            </button>
          </div>
        )}
      </section>
      <section className="qa-panel qa-stack">
        <h3>3. Pre-delivery checklist</h3>
        {edit && (
          <p className="qa-muted">
            Complete all six checks. Explain each N/A. Add and pass a work entry
            before signing.
          </p>
        )}
        {checks.map((text, i) => (
          <div className="qa-check" key={text}>
            <span>{text}</span>
            {edit ? (
              <>
                <div role="group" aria-label={text}>
                  {["Yes", "N/A"].map((answer) => (
                    <button
                      className="qa-btn"
                      key={answer}
                      aria-pressed={values[i].answer === answer}
                      onClick={() => setCheck(i, "answer", answer)}
                    >
                      {answer}
                    </button>
                  ))}
                </div>
                <input
                  aria-label={"Notes for " + text}
                  placeholder={
                    values[i].answer === "N/A"
                      ? "Reason required…"
                      : "Notes / initials…"
                  }
                  value={values[i].note}
                  maxLength={400}
                  onChange={(e) => setCheck(i, "note", e.target.value)}
                />
              </>
            ) : (
              <>
                <b>{s.checks?.[i]?.answer || "Pending"}</b>
                <span>{s.checks?.[i]?.note}</span>
              </>
            )}
          </div>
        ))}
        {edit && (
          <button
            className="qa-btn qa-primary"
            disabled={
              busy ||
              !validChecks(values) ||
              !log.some((e) => e.version > cycle) ||
              pending.length > 0 ||
              String(
                s.history.find(
                  (h) =>
                    h.action === "check" &&
                    Number(h.data.entry) === log.at(-1)?.version,
                )?.data.pass,
              ) !== "true"
            }
            onClick={() => save("design", { checks: values })}
          >
            Sign checklist as {name(w.me)}
          </button>
        )}
      </section>
      <section className="qa-panel qa-stack">
        <h3>4. Approval & release</h3>
        {revisionPending && (
          <p className="text-red">
            Resolve the project revision in Reviews &amp; revisions before
            release.
          </p>
        )}
        {unfinished.length > 0 && (
          <details open={s.stage === "release"}>
            <summary>
              {unfinished.length} unfinished{" "}
              {unfinished.length === 1 ? "task" : "tasks"} · Check before
              delivery
            </summary>
            {unfinished.map((t) => (
              <p key={t.id}>
                {t.title} · {t.state} ·{" "}
                {t.owner || name(t.assignee_id ?? undefined)}
              </p>
            ))}
          </details>
        )}
        <p className="qa-muted">
          Each entry records the signed-in person. A lead may perform all
          checks. Release clears the QA requirement. Delivery is a separate
          project action.
        </p>
        {s.history.map((h) => (
          <div key={h.version} className="qa-line">
            <div>
              {actions[h.action]} · {h.name}
              {h.data.note && <small>{h.data.note}</small>}
              {h.action === "check" && (
                <small>{h.data.pass ? "Passed" : "Changes needed"}</small>
              )}
              {h.data.brief && (
                <details className="qa-hide">
                  <summary>Submitted brief</summary>
                  <p>{h.data.brief}</p>
                  <p>{h.data.folder}</p>
                </details>
              )}
              {h.data.checks && (
                <details className="qa-hide">
                  <summary>Signed checklist</summary>
                  {h.data.checks.map((c, i) => (
                    <p key={i}>
                      {checks[i]} · {c.answer} {c.note}
                    </p>
                  ))}
                </details>
              )}
            </div>
            <small>{new Date(h.at).toLocaleString()}</small>
          </div>
        ))}
        {active && s.stage === "verify" && (
          <button
            className="qa-btn qa-primary"
            disabled={busy}
            onClick={() => save("verify", {})}
          >
            Confirm lead verification
          </button>
        )}
        {active && s.stage === "release" && (
          <button
            className="qa-btn qa-primary"
            disabled={busy || revisionPending}
            onClick={() => save("release", {})}
          >
            Release for delivery & notify admins
          </button>
        )}
        {active && ["verify", "release", "released"].includes(s.stage) && (
          <details className="qa-hide">
            <summary>Return for changes</summary>
            <label>
              Reason
              <input
                maxLength={1200}
                value={change}
                onChange={(e) => setChange(e.target.value)}
              />
            </label>
            <button
              className="qa-btn"
              disabled={!change.trim() || busy}
              onClick={() => save("return", { note: change.trim() })}
            >
              Reopen checklist
            </button>
          </details>
        )}
      </section>
    </article>
  );
}
