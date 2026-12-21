"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Role, View } from "@/lib/types";
import { visibleViewsByRole } from "@/lib/constants";

// Only the view name goes in the URL. Keep record IDs and search text
// in this tab's memory, separate for each authenticated workspace session.
type Entry = { view: View; fields: Map<string, unknown> };
let current: Entry | undefined;

export function useWorkspaceView(
  role: Role,
  profile: string,
  reset: () => void,
) {
  const [view, setView] = useState<View>("Dashboard");
  const resetRef = useRef(reset);
  useEffect(() => {
    resetRef.current = reset;
  }, [reset]);
  const entries = useRef(new Map<string, Entry>());
  const go = useCallback((next: View) => {
    if (current?.view !== next) {
      const id = crypto.randomUUID();
      current = { view: next, fields: new Map() };
      entries.current.set(id, current);
      const url = new URL(location.href);
      url.searchParams.set("view", next);
      window.history.pushState({ portalEntry: id }, "", url);
    }
    setView(next);
  }, []);
  useEffect(() => {
    if (!profile) return;
    const saved = entries.current;
    const allowed = (v: View) => visibleViewsByRole[role].includes(v);
    function restore() {
      const id = history.state?.portalEntry;
      const entry = saved.get(id);
      if (entry && allowed(entry.view)) current = entry;
      else {
        const requested = new URL(location.href).searchParams.get(
          "view",
        ) as View;
        current = {
          view: allowed(requested) ? requested : "Dashboard",
          fields: new Map(),
        };
        const key = crypto.randomUUID();
        saved.set(key, current);
        history.replaceState({ portalEntry: key }, "", location.href);
      }
      resetRef.current();
      setView(current.view);
    }
    restore();
    window.addEventListener("popstate", restore);
    return () => {
      window.removeEventListener("popstate", restore);
      saved.clear();
      current = undefined;
    };
  }, [role, profile]);
  return [view, go] as const;
}

export function useQueueField<T>(view: View, key: string, initial: T) {
  const [value, setValue] = useState<T>(() =>
    current?.view === view && current.fields.has(key)
      ? (current.fields.get(key) as T)
      : initial,
  );
  useEffect(() => {
    if (current?.view === view) current.fields.set(key, value);
  }, [view, key, value]);
  return [value, setValue] as const;
}

export function projectFromHistory() {
  return current?.view === "Projects"
    ? (current.fields.get("project") as string | undefined)
    : undefined;
}
export function rememberProject(id: string | null) {
  if (current?.view === "Projects") current.fields.set("project", id);
}
