"use client";
// Attendance + daily report helpers (migration 20261228b_attendance.sql).
import { supabase } from "@/lib/supabase";

export type AttendanceRow = {
  id: string;
  user_id: string;
  work_date: string;
  mode: "office" | "home" | "field";
  check_in_at: string;
  check_out_at: string | null;
  check_in_note: string | null;
  done_today: string | null;
  blockers: string | null;
  plan_tomorrow: string | null;
  timezone: string | null;
  device: string | null;
};
export type LoginEvent = { id: number; user_id: string; at: string; device: string | null; timezone: string | null };

/** Local calendar date (YYYY-MM-DD) of this browser. */
export function localDay(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "";
  }
};
/** Short device label, e.g. "Chrome · Windows". */
export function deviceLabel(ua = typeof navigator === "undefined" ? "" : navigator.userAgent) {
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} · ${os}` : browser;
}
export const time = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—";
export function hours(a: AttendanceRow) {
  if (!a.check_out_at) return null;
  const h = (Date.parse(a.check_out_at) - Date.parse(a.check_in_at)) / 3600000;
  return Number.isFinite(h) && h >= 0 ? h : null;
}
export const modeLabel = { office: "Office", home: "Home", field: "Field / visit" } as const;

/** Log this sign-in / app open (the database keeps max one row per hour). Silent if the migration is missing. */
export async function logPortalLogin() {
  if (!supabase) return;
  try {
    await supabase.rpc("log_portal_login", { tz: browserZone(), agent: deviceLabel() });
  } catch {
    /* ignore */
  }
}
