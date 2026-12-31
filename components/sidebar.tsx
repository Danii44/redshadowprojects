import React, { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import { ChevronDown, X, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { nav, visibleViewsByRole } from "@/lib/constants";
import type { Notification, Role, View } from "@/lib/types";
import { Avatar } from "@/components/ui/avatar";
import { CompanyLogo } from "@/components/ui/company-logo";
import { supabase } from "@/lib/supabase";

interface SidebarProps {
  role: Role;
  view: View;
  setView: (view: View) => void;
  userName: string;
  avatarUrl?: string | null;
  notifications: Notification[];
  myTaskCount?: number;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  setAccountPanel: (panel: "profile" | "password" | null) => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  hideProjectModules?: boolean;
}

export function Sidebar({
  role,
  view,
  setView,
  userName,
  avatarUrl,
  myTaskCount = 0,
  menuOpen,
  setMenuOpen,
  setAccountPanel,
  collapsed = false,
  onToggleCollapse,
  hideProjectModules = false,
}: SidebarProps) {
  const router = useRouter();
  const { setTheme } = useTheme();
  const [accountMenu, setAccountMenu] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Focus after the mobile drawer has become visible in the next frame.
    const focusFrame = window.requestAnimationFrame(() => {
      sidebarRef.current?.querySelector<HTMLButtonElement>("nav button")?.focus();
    });
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenuOpen(false);
      }
      if (event.key !== "Tab") return;
      const controls = Array.from(
        sidebarRef.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), a[href], summary",
        ) ?? [],
      ).filter((element) => element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      window.cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [menuOpen, setMenuOpen]);

  useEffect(() => {
    if (!accountMenu) return;
    const dismiss = (event: PointerEvent) => {
      if (!accountRef.current?.contains(event.target as Node))
        setAccountMenu(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAccountMenu(false);
        accountButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [accountMenu]);

  const projectModules: View[] = ["Projects", "Revisions", "Quality"];
  const visibleNavItems = nav.filter(n => visibleViewsByRole[role]?.includes(n.label) && !(hideProjectModules && projectModules.includes(n.label)));
  const primaryLabels: View[] = role === "Team Member"
    ? ["Dashboard", "My Work", "Projects", "Calendar", "Revisions", "Quality", "Attendance"]
    : ["Dashboard", "Projects", "Tasks", "Revisions", "Quality", "My Tasks", "Attendance", "Calendar", "Team"];
  const primaryNav = visibleNavItems.filter(n => primaryLabels.includes(n.label));
  const secondaryNav = visibleNavItems.filter(n => !primaryLabels.includes(n.label) && n.label !== "Notifications");
  const renderNavItem = (n: (typeof nav)[number]) => {
    const isActive =
      view === n.label ||
      (role === "Team Member" && n.label === "My Work" && ["My Tasks", "Daily Work", "Tasks"].includes(view));

    return (
      <button key={n.label} aria-label={n.label} aria-current={isActive ? "page" : undefined}
        title={collapsed ? n.label : undefined}
        onClick={() => { setView(n.label); setMenuOpen(false); }}
        className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition cursor-pointer ${
          collapsed ? "lg:justify-center lg:px-2" : ""
        } ${isActive ? "studio-nav-active" : "text-secondary-foreground hover:bg-card hover:text-foreground"}`}>
        <span className={isActive ? "text-primary" : "text-muted-foreground"}><n.icon size={18}/></span>
        <span className={collapsed ? "lg:hidden" : ""}>{n.label}</span>
        {(n.label === "My Work" || n.label === "My Tasks") && myTaskCount > 0 && (
          <span
            className={`ml-auto rounded-md bg-muted px-1.5 py-0.5 text-xs ${
              collapsed ? "lg:hidden" : ""
            }`}
            aria-label={`${myTaskCount} active assignments`}
          >
            {myTaskCount}
          </span>
        )}
      </button>
    );
  };

  return (
    <aside
      ref={sidebarRef}
      id="workspace-navigation"
      data-open={menuOpen}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && menuOpen &&
          !event.currentTarget.contains(document.activeElement)) {
          event.currentTarget.querySelector<HTMLButtonElement>("nav button")?.focus();
        }
      }}
      aria-label="Workspace sidebar"
      className={`workspace-sidebar fixed inset-y-0 left-0 z-40 flex flex-col text-foreground transition-transform duration-200 ease-out lg:transition-none ${
        collapsed ? "lg:w-[68px]" : "lg:w-[232px]"
      } w-[232px] lg:translate-x-0 ${
        menuOpen ? "translate-x-0" : "-translate-x-full"
      }`}
    >
      <div className={`flex h-16 shrink-0 items-center gap-2 px-3.5 border-b border-border/50 ${collapsed ? "lg:justify-center" : ""}`}>
        <CompanyLogo />
        <div className={collapsed ? "lg:hidden" : ""}>
          <div className="text-sm font-semibold tracking-tight">RED SHADOW</div>
          <div className="mt-0.5 text-[10px] font-medium tracking-[.18em] text-muted-foreground">
            DESIGNS
          </div>
        </div>
        {onToggleCollapse && (
          <button
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="ml-auto hidden lg:grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:bg-card hover:text-foreground transition cursor-pointer"
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        )}
        <button
          aria-label="Close navigation"
          className="ml-auto grid h-10 w-10 place-items-center rounded-xl text-muted-foreground hover:bg-card lg:hidden"
          onClick={() => setMenuOpen(false)}
        >
          <X size={18} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-3">
        <p className={`mb-2 px-2 text-[10px] font-semibold uppercase tracking-[.16em] text-muted-foreground ${collapsed ? "lg:hidden" : ""}`}>
          Workspace
        </p>
        <nav key={collapsed?"compact":"full"} aria-label="Main navigation" className="space-y-1">
          {primaryNav.map(renderNavItem)}
          {secondaryNav.length > 0 && <details key={secondaryNav.some(n => n.label === view) ? "active" : "idle"} open={secondaryNav.some(n => n.label === view)} className="mt-4 border-t border-border pt-3">
            <summary className={`min-h-10 cursor-pointer px-2 py-2 text-xs font-semibold text-muted-foreground ${collapsed ? "lg:hidden" : ""}`}>Management & reports</summary>
            <div className="space-y-1">{secondaryNav.map(renderNavItem)}</div>
          </details>}
        </nav>
      </div>

      <div ref={accountRef} className={`relative mx-2.5 mb-4 mt-2 shrink-0 ${collapsed ? "lg:mx-1.5" : ""}`}>
        {accountMenu && (
          <div className="absolute bottom-full mb-2 left-0 w-56 overflow-hidden rounded-xl border border-border bg-card p-1 shadow-lg z-50">
            <button
              onClick={() => {
                setAccountPanel("profile");
                setAccountMenu(false);
              }}
              className="w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            >
              View profile
            </button>
            <button
              onClick={() => {
                setAccountPanel("password");
                setAccountMenu(false);
              }}
              className="w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            >
              Change password
            </button>
            <button onClick={() => { setTheme("system"); setAccountMenu(false); }} className="w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-muted cursor-pointer">Use system appearance</button>
            <button
              onClick={async () => {
                await supabase?.auth.signOut();
                router.push("/login");
              }}
              className="w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-red hover:bg-red-soft cursor-pointer"
            >
              Sign out
            </button>
          </div>
        )}
        <button
          ref={accountButtonRef}
          aria-expanded={accountMenu}
          aria-label={`Account: ${userName}`}
          onClick={() => setAccountMenu((open) => !open)}
          className={`flex w-full items-center gap-2.5 rounded-xl border border-border bg-card p-2 text-left hover:bg-card cursor-pointer ${
            collapsed ? "lg:justify-center lg:p-2" : ""
          }`}
        >
          <Avatar name={userName} src={avatarUrl} size="sm" />
          <div className={`min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
            <p className="truncate text-xs font-semibold">{userName}</p>
            <p className="text-[10px] text-muted-foreground">{role}</p>
          </div>
          <ChevronDown
            className={`ml-auto text-muted-foreground transition ${
              accountMenu ? "rotate-180" : ""
            } ${collapsed ? "lg:hidden" : ""}`}
            size={14}
          />
        </button>
      </div>
    </aside>
  );
}
