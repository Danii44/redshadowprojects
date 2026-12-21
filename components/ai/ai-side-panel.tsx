"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { Bot, X, Send, Loader2, Trash2 } from "lucide-react";
import type { Project, Task } from "@/lib/types";
import { supabase } from "@/lib/supabase";
import { AIActionCard, type ProposedAction } from "./ai-action-card";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  proposedAction?: ProposedAction | null;
  timestamp: number;
}

interface AISidePanelProps {
  open: boolean;
  onClose: () => void;
  projects?: Project[];
  tasks?: Task[];
  userName?: string;
  notify: (msg: string) => void;
  onRefresh?: () => void;
}

export function AISidePanel({
  open,
  onClose,
  userName = "Team Member",
  notify,
  onRefresh,
}: AISidePanelProps) {
  const [messages, setMessages] = useState<Message[]>(() => [
    {
      id: "panel-greeting",
      role: "assistant",
      content: `Hello ${userName}. Ask me about project deadlines, workload, or schedule updates.`,
      timestamp: Date.now(),
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const follow = useRef(true);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      if (follow.current) messagesEndRef.current?.scrollIntoView({ block:"nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    }
  }, [open, messages, loading]);

  // Proactive role-specific daily briefing on open
  useEffect(() => {
    if (!open || messages.length > 1) return;
    let mounted = true;
    const fetchBriefing = async () => {
      try {
        if (!supabase) return;
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) return;

        const res = await fetch("/api/ai/chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            messages: [{ role: "user", content: "briefing" }],
          }),
        });

        if (!res.ok) return;
        const data = (await res.json()) as {
          text?: string;
          proposedAction?: ProposedAction | null;
        };
        if (mounted && data.text) {
          setMessages([
            {
              id: "daily-briefing-panel",
              role: "assistant",
              content: data.text,
              proposedAction: data.proposedAction || null,
              timestamp: Date.now(),
            },
          ]);
        }
      } catch {
        // Fallback to initial greeting
      }
    };

    fetchBriefing();
    return () => {
      mounted = false;
    };
  }, [open, messages.length]);

  const handleSend = useCallback(
    async (textToSend?: string) => {
      const text = (textToSend || input).trim();
      if (!text || loading) return;

      const nowTime = Date.now();
      const userMessage: Message = {
        id: `user-${nowTime}`,
        role: "user",
        content: text,
        timestamp: nowTime,
      };

      follow.current=true;
      setMessages((prev) => [...prev, userMessage]);
      setInput("");
      setLoading(true);

      try {
        if (!supabase) throw new Error("Database unavailable");
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) throw new Error("Not signed in");

        const res = await fetch("/api/ai/chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            messages: [...messages, userMessage].map((m) => ({
              role: m.role,
              content: m.content,
            })),
          }),
        });

        const data = (await res.json()) as {
          error?: string;
          text?: string;
          proposedAction?: ProposedAction | null;
        };
        if (!res.ok)
          throw new Error(data.error || "Failed to receive AI response.");

        const assistantTime = Date.now();
        const assistantMessage: Message = {
          id: `assistant-${assistantTime}`,
          role: "assistant",
          content: data.text || "Analyzed workspace.",
          proposedAction: data.proposedAction || null,
          timestamp: assistantTime,
        };
        setMessages((prev) => [...prev, assistantMessage]);
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : "Error connecting to AI";
        const errorTime = Date.now();
        setMessages((prev) => [
          ...prev,
          {
            id: `error-${errorTime}`,
            role: "assistant",
            content: `⚠️ ${msg}`,
            timestamp: errorTime,
          },
        ]);
      } finally {
        setLoading(false);
      }
    },
    [input, loading, messages],
  );

  const handleActionExecuted = useCallback(
    (message: string, id: string) => {
      notify(message);
      onRefresh?.();
      const actionTime = Date.now();
      setMessages((prev) => [
        ...prev.map((item) =>
          item.id === id ? { ...item, proposedAction: null } : item,
        ),
        {
          id: `system-${actionTime}`,
          role: "assistant",
          content: `✓ Action completed: ${message}`,
          timestamp: actionTime,
        },
      ]);
    },
    [notify, onRefresh],
  );

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="Studio assistant"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
      className="fixed bottom-4 right-4 z-50 flex h-[min(40rem,calc(100dvh-2rem))] w-[min(26rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-2xl motion-safe:animate-in motion-safe:slide-in-from-right duration-200"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border px-4 py-3 bg-subtle">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/20 text-primary">
            <Bot size={16} />
          </div>
          <div>
            <h3 className="text-xs font-bold text-foreground">
              AI Project Coordinator
            </h3>
            <span className="text-[10px] text-muted-foreground">
              Workspace Scoped
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() =>
              setMessages([
                {
                  id: "greeting",
                  role: "assistant",
                  content: "Chat cleared. What can I check for you?",
                  timestamp: Date.now(),
                },
              ])
            }
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            title="Clear chat"
          >
            <Trash2 size={13} />
          </button>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            title="Close panel"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div onScroll={event=>{const el=event.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<72}} className="flex-1 overflow-y-auto overscroll-contain p-3.5 space-y-3 bg-background">
        {messages.map((m) => {
          const isUser = m.role === "user";
          return (
            <div
              key={m.id}
              className={`flex gap-2.5 ${isUser ? "justify-end" : "justify-start"}`}
            >
              {!isUser && (
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/20 text-primary mt-0.5">
                  <Bot size={13} />
                </div>
              )}
              <div
                className={`max-w-[85%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                  isUser
                    ? "bg-primary text-white font-medium"
                    : "border border-border bg-subtle text-foreground"
                }`}
              >
                <div className="whitespace-pre-wrap">{m.content}</div>
                {m.proposedAction && (
                  <AIActionCard
                    action={m.proposedAction}
                    onExecuted={(message) =>
                      handleActionExecuted(message, m.id)
                    }
                    onDismiss={() => {
                      setMessages((prev) =>
                        prev.map((item) =>
                          item.id === m.id
                            ? { ...item, proposedAction: null }
                            : item,
                        ),
                      );
                    }}
                  />
                )}
              </div>
            </div>
          );
        })}

        {loading && (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-subtle p-2.5 text-xs text-muted-foreground">
            <Loader2 size={13} className="animate-spin text-primary" />
            <span>Analyzing workspace...</span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="border-t border-border bg-card p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-label="Ask the studio assistant"
            placeholder="Try “mere tasks” or “task banao…”"
            disabled={loading}
            className="flex-1 rounded-lg border border-border bg-subtle px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-white hover:bg-[#6b58e3] cursor-pointer disabled:opacity-40"
          >
            <Send size={13} />
          </button>
        </form>
      </div>
    </div>
  );
}
