"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Bot,
  Send,
  Briefcase,
  Trash2,
  Loader2,
} from "lucide-react";
import type { Project, Task } from "@/lib/types";
import { supabase } from "@/lib/supabase";
import { AIActionCard, type ProposedAction } from "@/components/ai/ai-action-card";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  proposedAction?: ProposedAction | null;
  timestamp: number;
}

const SUGGESTED_PROMPTS = [
  "I am working on 3D render due tomorrow",
  "What tasks should I prioritize today?",
  "Show all overdue projects and tasks.",
  "Which projects are behind schedule?",
  "Summarize project activity and delivery readiness.",
];

interface AIAssistantViewProps {
  projects: Project[];
  tasks?: Task[];
  userName?: string;
  notify: (msg: string) => void;
  onRefresh?: () => void;
}

export function AIAssistantView({
  projects,
  userName = "Team Member",
  notify,
  onRefresh,
}: AIAssistantViewProps) {
  const [messages, setMessages] = useState<Message[]>(() => [
    {
      id: "initial-greeting",
      role: "assistant",
      content: `Hello ${userName}. I am your dedicated Studio Project Coordinator. I can help you analyze deadlines, prioritize tasks, detect overdue projects, and plan work schedules.`,
      timestamp: Date.now(),
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all");
  const follow = useRef(true);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    if (follow.current) messagesEndRef.current?.scrollIntoView({ block:"nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, loading]);

  // Proactive role-specific daily briefing on open/mount
  useEffect(() => {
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
        const data = (await res.json()) as { text?: string; proposedAction?: ProposedAction | null };
        if (mounted && data.text) {
          setMessages([
            {
              id: "daily-briefing",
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
  }, []);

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
        if (!supabase) throw new Error("Supabase is unavailable.");
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;

        if (!token) {
          throw new Error("You must be signed in to consult the AI coordinator.");
        }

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
            projectIdContext: selectedProjectId !== "all" ? selectedProjectId : undefined,
          }),
        });

        const data = (await res.json()) as { error?: string; text?: string; proposedAction?: ProposedAction | null };
        if (!res.ok) {
          throw new Error(data.error || "Failed to receive AI response.");
        }

        const assistantTime = Date.now();
        const assistantMessage: Message = {
          id: `assistant-${assistantTime}`,
          role: "assistant",
          content: data.text || "I have analyzed your workspace.",
          proposedAction: data.proposedAction || null,
          timestamp: assistantTime,
        };

        setMessages((prev) => [...prev, assistantMessage]);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Error connecting to AI service.";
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
    [input, loading, messages, selectedProjectId],
  );

  const handleActionExecuted = useCallback(
    (message: string) => {
      notify(message);
      onRefresh?.();
      const actionTime = Date.now();
      setMessages((prev) => [
        ...prev,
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

  return (
    <div className="flex h-[calc(100vh-5rem)] flex-col rounded-2xl border border-border bg-background overflow-hidden">
      {/* Linear Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-5 py-3.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/20 text-primary">
            <Bot size={18} />
          </div>
          <div>
            <h1 className="text-sm font-bold text-foreground flex items-center gap-2">
              Project Coordinator
              <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                Workspace Restricted
              </span>
            </h1>
            <p className="text-xs text-muted-foreground">
              Intelligent scheduling, overdue monitoring &amp; task planning.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Project Context Selector */}
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Briefcase size={13} />
            <select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="rounded-lg border border-border bg-subtle px-2.5 py-1.5 text-xs font-semibold text-foreground outline-none focus:border-primary"
            >
              <option value="all">Entire Workspace (All Projects)</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={() =>
              setMessages([
                {
                  id: "greeting",
                  role: "assistant",
                  content: "Conversation cleared. How can I assist with your workspace schedule today?",
                  timestamp: Date.now(),
                },
              ])
            }
            title="Clear chat history"
            className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-subtle hover:text-foreground transition cursor-pointer"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </header>

      {/* Message Stream */}
      <div onScroll={event=>{const el=event.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<72}} className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4">
        {messages.map((message) => {
          const isUser = message.role === "user";
          return (
            <div
              key={message.id}
              className={`flex gap-3 ${isUser ? "justify-end" : "justify-start"}`}
            >
              {!isUser && (
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/20 text-primary mt-0.5">
                  <Bot size={15} />
                </div>
              )}

              <div
                className={`max-w-2xl rounded-2xl px-4 py-3 text-xs leading-relaxed ${isUser
                    ? "bg-primary text-white font-medium"
                    : "border border-border bg-subtle text-foreground"
                  }`}
              >
                <div className="whitespace-pre-wrap">{message.content}</div>

                {message.proposedAction && (
                  <AIActionCard
                    action={message.proposedAction}
                    onExecuted={handleActionExecuted}
                    onDismiss={() => {
                      setMessages((prev) =>
                        prev.map((m) =>
                          m.id === message.id ? { ...m, proposedAction: null } : m,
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
          <div className="flex items-center gap-3">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/20 text-primary">
              <Bot size={15} />
            </div>
            <div className="flex items-center gap-2 rounded-2xl border border-border bg-subtle px-4 py-2.5 text-xs text-muted-foreground">
              <Loader2 size={14} className="animate-spin text-primary" />
              <span>Analyzing studio workspace data...</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Suggested Prompts Pills */}
      {messages.length <= 3 && !loading && (
        <div className="px-5 py-2 border-t border-border/50 bg-card/60">
          <p className="text-[11px] font-semibold text-muted-foreground mb-1.5 uppercase tracking-wider">
            Suggested Prompts
          </p>
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                onClick={() => handleSend(prompt)}
                className="rounded-lg border border-border bg-subtle px-2.5 py-1 text-[11px] font-medium text-secondary-foreground hover:border-primary hover:text-foreground transition cursor-pointer"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Input Bar */}
      <div className="border-t border-border bg-card p-3.5 shrink-0">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="relative flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about project deadlines, overdue work, or schedule planning..."
            disabled={loading}
            className="flex-1 rounded-xl border border-border bg-subtle px-4 py-2.5 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-white hover:bg-[#6b58e3] transition shadow-xs cursor-pointer disabled:opacity-40"
          >
            <Send size={14} />
          </button>
        </form>
        <p className="mt-1.5 text-center text-[10px] text-muted-foreground">
          AI operates strictly on workspace projects and tasks. Write actions require explicit confirmation.
        </p>
      </div>
    </div>
  );
}
