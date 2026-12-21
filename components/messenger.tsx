"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Bot,
  MessageCircle,
  Minus,
  Search,
  Send,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";

export type DirectMessage = {
  id: string;
  sender_id: string;
  recipient_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
};
type Peer = {
  peer: string;
  name: string;
  latest: string | null;
  sent_at: string | null;
  unread: number;
};
type Preview = {
  peers: Peer[];
  messages: DirectMessage[];
  send: (to: string, body: string) => void;
  read: (peer: string) => void;
};
type Props = {
  me: string;
  open: boolean;
  peer: string;
  toggle: (open: boolean) => void;
  select: (peer: string) => void;
  onAI: () => void;
  onRefresh?: () => void;
  preview?: Preview;
};
const time = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const batch = 40;

export function Messenger({
  me,
  open,
  peer,
  toggle,
  select,
  onAI,
  onRefresh,
  preview,
}: Props) {
  const [directory, setDirectory] = useState<Peer[]>([]);
  const [thread, setThread] = useState<{ key: string; rows: DirectMessage[] }>({
    key: "",
    rows: [],
  });
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [limit, setLimit] = useState(batch);
  const [sending, setSending] = useState(false);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  const [tick, reload] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const peers = preview?.peers ?? directory;
  const current = peers.find((p) => p.peer === peer);
  const unread = peers.reduce((n, p) => n + Number(p.unread), 0);
  const rows = preview
    ? preview.messages
        .filter(
          (m) =>
            (m.sender_id === me && m.recipient_id === peer) ||
            (m.sender_id === peer && m.recipient_id === me),
        )
        .slice(-limit)
    : current && thread.key === peer
      ? thread.rows
      : [];
  const last = rows.at(-1);
  const draft = drafts[peer] ?? "";
  const demo = !!preview;

  useEffect(() => {
    const db = supabase;
    if (demo || !db || !me) return;
    let alive = true,
      seq = 0;
    async function sync() {
      if (!db || document.hidden) return;
      const serial = ++seq;
      const inbox = await db.rpc("message_inbox");
      if (!alive || serial !== seq) return;
      setOffline(!!inbox.error);
      if (inbox.error) return;
      const people: Peer[] = inbox.data ?? [];
      setDirectory(people);
      if (!open || !people.some((p) => p.peer === peer)) return;
      const { data, error } = await db
        .from("direct_messages")
        .select("*")
        .or(
          "and(sender_id.eq." +
            me +
            ",recipient_id.eq." +
            peer +
            "),and(sender_id.eq." +
            peer +
            ",recipient_id.eq." +
            me +
            ")",
        )
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit);
      if (!alive || serial !== seq) return;
      if (error) {
        setOffline(true);
        return;
      }
      const items: DirectMessage[] = (data ?? []).reverse();
      setThread({ key: peer, rows: items });
      if (
        items.some((m) => m.recipient_id === me && !m.read_at) &&
        document.hasFocus() &&
        !document.hidden &&
        follow.current
      ) {
        const result = await db.rpc("read_conversation", {
          peer,
          through_time: items.at(-1)?.created_at,
        });
        if (!alive || serial !== seq) return;
        if (result.error) {
          setOffline(true);
          return;
        }
        setDirectory((prev) =>
          prev.map((p) => (p.peer === peer ? { ...p, unread: 0 } : p)),
        );
        onRefresh?.();
      }
    }
    const refresh = () => void sync();
    const channel = db
      .channel("dm:" + me + ":" + crypto.randomUUID())
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "direct_messages",
          filter: "recipient_id=eq." + me,
        },
        refresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "direct_messages",
          filter: "sender_id=eq." + me,
        },
        refresh,
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") refresh();
      });
    refresh();
    const timer = window.setInterval(refresh, open ? 15000 : 60000);
    window.addEventListener("focus", refresh);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      void db.removeChannel(channel);
    };
  }, [me, open, peer, limit, demo, tick, onRefresh]);

  useEffect(() => {
    if (open && follow.current)
      end.current?.scrollIntoView({ block: "nearest" });
  }, [last?.id, peer, open]);
  useEffect(() => {
    if (open && peer && window.matchMedia("(min-width: 768px)").matches)
      input.current?.focus();
    else if (open) dialog.current?.focus({ preventScroll: true });
  }, [open, peer, current?.name]);

  function choose(id: string) {
    follow.current = true;
    setError("");
    setQuery("");
    setLimit(batch);
    select(id);
    if (id) preview?.read(id);
  }
  const restoreLauncher = useRef(false);
  useEffect(() => {
    if (!open && restoreLauncher.current) {
      restoreLauncher.current = false;
      launcher.current?.focus({ preventScroll: true });
    }
  }, [open]);
  function close() {
    restoreLauncher.current = true;
    toggle(false);
  }
  function minimize() {
    const panel = dialog.current;
    if (
      !panel?.animate ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return close();
    const exit = panel.animate(
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: "translateY(6px) scale(.985)" },
      ],
      { duration: 110, easing: "ease-in" },
    );
    exit.onfinish = () => {
      if (panel.isConnected) close();
    };
  }
  async function send() {
    const text = draft.trim();
    if (!text || sending || !current || text.length > 4000) return;
    setSending(true);
    setError("");
    try {
      if (preview) preview.send(peer, text);
      else {
        if (!supabase) throw Error();
        const { error } = await supabase
          .from("direct_messages")
          .insert({ recipient_id: peer, body: text });
        if (error) throw error;
        reload((n) => n + 1);
      }
      follow.current = true;
      setDrafts((d) => ({ ...d, [peer]: d[peer] === draft ? "" : d[peer] }));
    } catch {
      setError("Message not sent. Your draft is saved here. Try again.");
    } finally {
      setSending(false);
    }
  }
  const matches = peers.filter((p) =>
    p.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const icon =
    "grid size-10 shrink-0 place-items-center rounded-full hover:bg-subtle focus-visible:ring-2 focus-visible:ring-primary";
  return (
    <div className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 sm:right-6 sm:bottom-6">
      <button
        ref={launcher}
        type="button"
        className={
          "relative grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg hover:brightness-110 " +
          (open ? "hidden" : "")
        }
        aria-label={"Messages, " + unread + " unread"}
        aria-expanded={open}
        onClick={() => {
          toggle(true);
          if (peer) preview?.read(peer);
        }}
      >
        <MessageCircle size={26} />
        {unread > 0 && (
          <span
            key={unread}
            className="portal-count absolute -right-1 -top-1 rounded-full bg-red-600 px-1.5 text-xs font-bold text-white"
          >
            {unread}
          </span>
        )}
      </button>
      {open && (
        <section
          ref={dialog}
          tabIndex={-1}
          role="dialog"
          aria-label="Messages"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close();
            }
          }}
          className="portal-chat flex outline-none h-[min(36rem,calc(100dvh-3rem))] w-[min(23rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl border border-border bg-card text-sm text-foreground shadow-2xl"
        >
          <header className="flex items-center gap-1 border-b border-border p-2">
            {peer && (
              <button
                className={icon}
                onClick={() => choose("")}
                aria-label="All conversations"
              >
                <ArrowLeft size={18} />
              </button>
            )}
            <div className="min-w-0 flex-1 px-1 sm:px-2">
              <h2 className="truncate font-semibold">
                {current?.name ?? "Messages"}
              </h2>
              <p className="text-xs text-muted-foreground">
                {peer ? "Private" : "Directory"}
              </p>
            </div>
            <button
              className={icon}
              aria-label="Studio assistant"
              title="Studio assistant"
              onClick={onAI}
            >
              <Bot size={19} />
            </button>
            <button
              className={icon}
              aria-label="Minimize messages"
              onClick={minimize}
            >
              <Minus size={18} />
            </button>
            <button
              className={icon}
              aria-label="Close messages"
              onClick={() => {
                choose("");
                close();
              }}
            >
              <X size={18} />
            </button>
          </header>
          {offline && (
            <p role="alert" className="bg-subtle p-3">
              Chat is unavailable.{" "}
              <button
                className="underline"
                onClick={() => reload((n) => n + 1)}
              >
                Retry
              </button>
            </p>
          )}
          {!peer ? (
            <>
              <div className="m-3 flex items-center gap-2 rounded-xl border border-border px-3 focus-within:ring-2 focus-within:ring-primary">
                <Search size={16} />
                <input
                  type="search"
                  aria-label="Find a teammate"
                  placeholder="Find a teammate…"
                  className="min-w-0 flex-1 bg-transparent py-3 outline-none"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <div className="flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
                {!query && (
                  <button
                    onClick={onAI}
                    className="mb-2 flex w-full items-center gap-3 rounded-xl bg-primary/10 p-3 text-left"
                  >
                    <Bot className="text-primary" />
                    <span>
                      <b>Studio assistant</b>
                      <span className="block text-xs text-muted-foreground">
                        Ask about work or draft a task
                      </span>
                    </span>
                  </button>
                )}
                {matches.map((p) => (
                  <button
                    key={p.peer}
                    onClick={() => choose(p.peer)}
                    className="flex w-full items-center gap-3 rounded-xl p-3 text-left hover:bg-subtle"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-subtle font-semibold">
                      {p.name.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">
                        {p.name}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {drafts[p.peer]
                          ? "Draft: " + drafts[p.peer]
                          : (p.latest ?? "Start a conversation")}
                      </span>
                    </span>
                    {p.unread > 0 && (
                      <span className="rounded-full bg-primary px-2 text-xs text-primary-foreground">
                        {p.unread}
                      </span>
                    )}
                  </button>
                ))}
                {!matches.length && !offline && (
                  <p className="p-4 text-muted-foreground">
                    {query ? "No teammates found." : "No conversations yet."}
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              <div
                role="log"
                aria-label="Conversation"
                className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4"
                onScroll={(e) => {
                  const el = e.currentTarget;
                  follow.current =
                    el.scrollHeight - el.scrollTop - el.clientHeight < 70;
                }}
              >
                {rows.length === limit && (
                  <button
                    className="underline"
                    onClick={() => setLimit((l) => l + batch)}
                  >
                    Show earlier messages
                  </button>
                )}
                {!rows.length && (
                  <p className="text-center text-xs text-muted-foreground">
                    {current
                      ? "Start with a text message."
                      : "Conversation unavailable"}
                  </p>
                )}
                {rows.map((m) => {
                  const mine = m.sender_id === me;
                  return (
                    <div key={m.id} className={mine ? "text-right" : ""}>
                      <p
                        className={
                          "inline-block max-w-[88%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-left [overflow-wrap:anywhere] " +
                          (mine
                            ? "rounded-br-sm bg-primary text-primary-foreground"
                            : "rounded-bl-sm bg-subtle")
                        }
                      >
                        {m.body}
                      </p>
                      <div className="mt-1 text-[10px] text-muted-foreground">
                        {time(m.created_at)}
                        {mine && (m.read_at ? " · Seen" : " · Sent")}
                      </div>
                    </div>
                  );
                })}
                <div ref={end} />
              </div>
              {error && (
                <p role="alert" className="px-4 text-xs text-red-500">
                  {error}
                </p>
              )}
              <form
                className="flex items-end gap-2 border-t border-border p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send();
                }}
              >
                <textarea
                  aria-label="Message"
                  ref={input}
                  placeholder="Write a message…"
                  rows={2}
                  maxLength={4000}
                  className="min-w-0 flex-1 resize-none rounded-xl bg-subtle p-3 text-base focus-visible:ring-2 focus-visible:ring-primary"
                  value={draft}
                  onChange={(e) =>
                    setDrafts({ ...drafts, [peer]: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                />
                <button
                  className="grid size-11 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"
                  aria-label="Send message"
                  disabled={!current || !draft.trim() || sending}
                >
                  <Send size={18} />
                </button>
              </form>
            </>
          )}
        </section>
      )}
    </div>
  );
}
