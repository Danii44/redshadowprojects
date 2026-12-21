import { Modal } from "@/components/ui/modal";
import React, { useEffect, useState } from "react";
import { Edit2, KeyRound, Plus, Search, Trash2, UserCheck, UserX, Users, X } from "lucide-react";
import { Pill } from "@/components/ui/pill";
import type { Project, Role, Task, User } from "@/lib/types";
import { getInitials } from "@/lib/utils";
import { supabase } from "@/lib/supabase";

function TemporaryPassword({value}:{value?:string}) {
  const [shown,setShown]=useState(false);
  if(!value)return <span>Not provided</span>;
  return <span className="inline-flex max-w-full flex-wrap items-center gap-2">
    <span className="break-all" aria-live="polite">{shown?value:"••••••••"}</span>
    <button type="button" aria-pressed={shown} className="min-h-9 px-2 underline underline-offset-4" onClick={()=>setShown(!shown)}>{shown?"Hide":"Reveal"} password</button>
  </span>;
}

interface SettingsViewProps {
  section?: "Team" | "Settings";
  onMessage?: (id:string)=>void;
  selfId?: string;
  onOpenTeam?: () => void;
  people: User[];
  projects?: Project[];
  tasks?: Task[];
  role?: Role;
  notify: (message: string) => void;
  onRefresh?: () => void;
}

const AVATAR_COLORS = [
  "bg-red-strong text-on-strong",
  "bg-purple-strong text-on-strong",
  "bg-blue-strong text-on-strong",
  "bg-amber-strong text-on-strong",
  "bg-green-strong text-on-strong",
  "bg-purple-strong text-on-strong",
  "bg-purple-strong text-on-strong",
  "bg-cyan-strong text-on-strong",
];

function getAvatarBg(index: number): string {
  return AVATAR_COLORS[index % AVATAR_COLORS.length];
}

function getAccessBadge(userRole: string) {
  const norm = userRole.toLowerCase();
  if (norm === "admin") {
    return (
      <span className="rounded-md bg-red-soft px-2 py-0.5 text-xs font-semibold uppercase text-red tracking-wide">
        ADMIN
      </span>
    );
  }
  if (norm === "project_leader" || norm === "leader" || norm === "manager") {
    return (
      <span className="rounded-md bg-purple-soft px-2 py-0.5 text-xs font-semibold uppercase text-purple tracking-wide">
        MANAGER
      </span>
    );
  }
  return (
    <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold uppercase text-muted-foreground tracking-wide">
      MEMBER
    </span>
  );
}

function getDisplayRoleTitle(userRole: string): string {
  const norm = userRole.toLowerCase();
  if (norm === "admin") return "Studio Lead / Admin";
  if (norm === "project_leader" || norm === "leader") return "Project Manager";
  return "Team Member";
}

interface TeamRecord {
  id: string;
  name: string;
  leader_id?: string | null;
}

interface TeamMemberRecord {
  id: string;
  team_id: string;
  user_id: string;
}

export function SettingsView({
  section = "Team",
  onOpenTeam, onMessage, selfId,
  people,
  projects = [],
  tasks = [],
  role: currentUserRole = "Admin",
  notify,
  onRefresh,
}: SettingsViewProps) {
  // Full directory incl. inactive accounts (the workspace hook only loads active ones)
  const [directory, setDirectory] = useState<User[]>([]);
  const allUsers = currentUserRole==="Admin" && directory.length ? directory : people;
  const members = allUsers.filter((u) => u.active !== false);
  const inactiveMembers = allUsers.filter((u) => u.active === false);
  const [peopleFilter, setPeopleFilter] = useState<"active" | "inactive">("active");
  const [peopleSearch, setPeopleSearch] = useState("");
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const [teamTab, setTeamTab] = useState<"people" | "departments">("people");
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMemberRecord[]>([]);
  const [teamMembershipsLoaded, setTeamMembershipsLoaded] = useState(false);
  const [teamMembershipLoadError, setTeamMembershipLoadError] = useState(
    supabase ? "" : "Department membership is unavailable.",
  );

  // Modals
  const [creatingMember, setCreatingMember] = useState(false);
  const [editingMember, setEditingMember] = useState<User | null>(null);

  const [memberForm, setMemberForm] = useState({
    name: "",
    email: "",
    role: "team_member",
  });

  const [editForm, setEditForm] = useState({
    name: "",
    email: "",
    role: "team_member",
    active: true,
  });

  const [teamForm, setTeamForm] = useState({ name: "", leaderId: "" });
  const [submitting, setSubmitting] = useState(false);
  const [resettingMemberId, setResettingMemberId] = useState<string | null>(null);
  const [createdUserInfo, setCreatedUserInfo] = useState<{
    name: string;
    email: string;
    tempPassword?: string;
  } | null>(null);
  const [resetPasswordInfo, setResetPasswordInfo] = useState<{
    name: string;
    email: string | null;
    tempPassword: string;
  } | null>(null);

  useEffect(() => {
    if (!supabase) return;
    Promise.all([
      supabase.from("teams").select("*"),
      supabase.from("team_members").select("*"),
    ]).then(([teamResult, memberResult]) => {
      const error = teamResult.error ?? memberResult.error;
      if (error) {
        setTeamMembershipLoadError(
          `Unable to load department memberships: ${error.message}`,
        );
        return;
      }
      setTeams(teamResult.data ?? []);
      setTeamMembers(memberResult.data ?? []);
      setTeamMembershipsLoaded(true);
    });
  }, [people]);

  useEffect(()=>{
    if (!supabase || currentUserRole!=="Admin") return;
    supabase
      .from("users")
      .select("id,name,email,role,active,avatar_url,auth_user_id")
      .order("name")
      .then(({ data }) => {
        if (data) setDirectory(data as User[]);
      });
  }, [people,currentUserRole]);

  const departmentOf = (userId: string) =>
    teams.find((team) =>
      teamMembers.some((m) => m.user_id === userId && m.team_id === team.id),
    );

  const setMemberActive = async (member: User, active: boolean) => {
    if (!supabase) return;
    if (!member.email) return notify("Add an email to this member first (Edit).");
    if (
      !active &&
      !window.confirm(
        `Deactivate ${member.name}? They can no longer sign in, but their projects and history stay. You can reactivate them any time.`,
      )
    )
      return;
    setStatusBusyId(member.id);
    const { data: sessionData } = await supabase.auth.getSession();
    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionData.session?.access_token ?? ""}`,
      },
      body: JSON.stringify({
        action: "update-member",
        profileId: member.id,
        name: member.name,
        email: member.email,
        role: member.role,
        active,
      }),
    });
    const result = (await response.json()) as { error?: string };
    setStatusBusyId(null);
    if (!response.ok) return notify(result.error || "Could not update member status");
    setDirectory((items) =>
      items.map((u) => (u.id === member.id ? { ...u, active } : u)),
    );
    notify(active ? `${member.name} reactivated` : `${member.name} deactivated`);
    refresh();
  };

  const changeDepartment = async (userId: string, teamId: string) => {
    if (!supabase) return;
    const { error: removeError } = await supabase
      .from("team_members")
      .delete()
      .eq("user_id", userId);
    if (removeError) return notify(removeError.message);
    let added: TeamMemberRecord | null = null;
    if (teamId) {
      const { data, error } = await supabase
        .from("team_members")
        .insert({ team_id: teamId, user_id: userId })
        .select()
        .single();
      if (error) return notify(error.message);
      added = data;
    }
    setTeamMembers((items) => [
      ...items.filter((item) => item.user_id !== userId),
      ...(added ? [added] : []),
    ]);
    notify(teamId ? "Department updated" : "Removed from department");
    onRefresh?.();
  };

  const changeTeamLeader = async (teamId: string, leaderId: string) => {
    if (!supabase) return;
    const { error } = await supabase
      .from("teams")
      .update({ leader_id: leaderId || null })
      .eq("id", teamId);
    if (error) return notify(error.message);
    setTeams((items) =>
      items.map((t) => (t.id === teamId ? { ...t, leader_id: leaderId || null } : t)),
    );
    notify("Team leader updated");
    onRefresh?.();
  };

  const refresh = () => {
    if (onRefresh) onRefresh();
    else window.location.reload();
  };

  // Compute Project and Task counts per member
  const getMemberStats = (memberId: string) => {
    const projectCount = projects.filter(
      (p) =>
        p.leader_id === memberId ||
        p.project_members?.some((m) => m.user_id === memberId),
    ).length;

    const openTaskCount = tasks.filter(
      (t) =>
        t.assignee_id === memberId &&
        !["Closed", "Cancelled", "Completed"].includes(t.state),
    ).length;

    return { projectCount, openTaskCount };
  };

  const createMember = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setSubmitting(true);
    setCreatedUserInfo(null);

    const { data: sessionData } = await supabase.auth.getSession();
    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionData.session?.access_token}`,
      },
      body: JSON.stringify(memberForm),
    });

    const result = (await response.json()) as {
      error?: string;
      tempPassword?: string;
      user?: User;
    };
    setSubmitting(false);

    if (!response.ok) {
      return notify(result.error || "Could not create user");
    }

    const tempPassword =
      result.tempPassword ||
      "TempPass" + Math.floor(1000 + Math.random() * 9000);

    setCreatedUserInfo({
      name: memberForm.name,
      email: memberForm.email,
      tempPassword,
    });

    setMemberForm({ name: "", email: "", role: "team_member" });
    notify("Member added successfully");
    setCreatingMember(false);
    refresh();
  };

  const updateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !editingMember) return;

    setSubmitting(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionData.session?.access_token ?? ""}`,
        },
        body: JSON.stringify({
          action: "update-member",
          profileId: editingMember.id,
          ...editForm,
        }),
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok)
        return notify(result.error || "Could not update member");

      setEditingMember(null);
      notify("Member updated");
      refresh();
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Could not update member",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const removeMember = async (member: User) => {
    if (
      !supabase ||
      !window.confirm(
        `Remove ${member.name}'s login and company access?`,
      )
    )
      return;

    const { data: sessionData } = await supabase.auth.getSession();
    const response = await fetch("/api/admin/users", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionData.session?.access_token}`,
      },
      body: JSON.stringify({ profileId: member.id }),
    });

    const result = (await response.json()) as { error?: string };
    if (!response.ok) return notify(result.error || "Could not remove member");

    notify("Member access removed");
    refresh();
  };

  const resetMemberPassword = async (member: User) => {
    if (
      !supabase ||
      !window.confirm(
        `Reset ${member.name}'s password? Their current password will stop working.`,
      )
    )
      return;

    setResettingMemberId(member.id);
    const { data: sessionData } = await supabase.auth.getSession();
    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionData.session?.access_token}`,
      },
      body: JSON.stringify({ action: "reset-password", profileId: member.id }),
    });

    const result = (await response.json()) as {
      error?: string;
      name?: string;
      email?: string | null;
      tempPassword?: string;
    };
    setResettingMemberId(null);

    if (!response.ok || !result.tempPassword)
      return notify(result.error || "Could not reset member password");

    setResetPasswordInfo({
      name: result.name || member.name,
      email: result.email ?? member.email,
      tempPassword: result.tempPassword,
    });
    notify("Password reset successfully");
  };

  const createTeam = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase) return;

    const { data, error } = await supabase
      .from("teams")
      .insert({
        name: teamForm.name,
        leader_id: teamForm.leaderId || null,
      })
      .select()
      .single();

    if (error) return notify(error.message);

    setTeams((items) => [...items, data]);
    setTeamForm({ name: "", leaderId: "" });
    notify("Team created");
    onRefresh?.();
  };

  const removeFromTeam = async (membership: { id: string }) => {
    if (!supabase) return;

    const { error } = await supabase
      .from("team_members")
      .delete()
      .eq("id", membership.id);

    if (error) return notify(error.message);

    setTeamMembers((items) => items.filter((item) => item.id !== membership.id));
    notify("Member removed from team");
    onRefresh?.();
  };

  const deleteTeam = async (team: { id: string; name: string }) => {
    if (!supabase || !window.confirm(`Delete team ${team.name}?`)) return;

    const { error } = await supabase.from("teams").delete().eq("id", team.id);
    if (error) return notify(error.message);

    setTeams((items) => items.filter((item) => item.id !== team.id));
    setTeamMembers((items) => items.filter((item) => item.team_id !== team.id));
    notify("Team deleted");
    onRefresh?.();
  };

  return (
    <div className="space-y-7">
      {/* Header Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">
            {section}
          </h1>
          <p className="mt-1 text-sm font-semibold text-muted-foreground">
            {section === "Team" ? `${members.length} team members` : "Workspace access and administration."}
          </p>
        </div>

        {section === "Settings" ? (
          <button onClick={onOpenTeam} className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground"><Users size={16} />Manage people</button>
        ) : currentUserRole === "Admin" && teamTab === "people" && (
          <button
            onClick={() => setCreatingMember(true)}
            className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-on-strong hover:bg-red-strong transition shadow-xs self-start sm:self-auto"
          >
            <Plus size={16} />
            Add Member
          </button>
        )}
      </div>

      {/* Temporary Password Alert banner if recently created */}
      {createdUserInfo && (
        <div className="rounded-2xl border border-green-border bg-green-soft p-5 text-green shadow-xs flex items-start justify-between">
          <div>
            <h3 className="font-semibold text-base">New Member Credentials Created</h3>
            <p className="mt-1 text-xs font-medium">
              Account created for <strong>{createdUserInfo.name}</strong> ({createdUserInfo.email}).
            </p>
            <div className="mt-2.5 inline-block rounded-xl bg-card px-3.5 py-1.5 border border-green-border font-mono text-xs font-semibold">
              Temporary Password: <TemporaryPassword key={createdUserInfo.email} value={createdUserInfo.tempPassword}/>
            </div>
          </div>
          <button
            aria-label="Dismiss account details" onClick={() => setCreatedUserInfo(null)}
            className="rounded-lg p-1 text-green hover:bg-green-soft"
          >
            <X size={18} />
          </button>
        </div>
      )}

      {resetPasswordInfo && (
        <div className="flex items-start justify-between rounded-2xl border border-amber-border bg-amber-soft p-5 text-amber shadow-xs">
          <div>
            <h3 className="text-base font-semibold">Password Reset</h3>
            <p className="mt-1 text-xs font-medium">
              Temporary password for <strong>{resetPasswordInfo.name}</strong>{" "}
              ({resetPasswordInfo.email || "No email on file"}). Share it securely.
            </p>
            <div className="mt-2.5 inline-block rounded-xl border border-amber-border bg-card px-3.5 py-1.5 font-mono text-xs font-semibold">
              Temporary Password: <TemporaryPassword key={resetPasswordInfo.email} value={resetPasswordInfo.tempPassword}/>
            </div>
          </div>
          <button
            onClick={() => setResetPasswordInfo(null)}
            className="rounded-lg p-1 text-amber hover:bg-amber-soft"
            title="Dismiss password notice"
          >
            <X size={18} />
          </button>
        </div>
      )}

      {section === "Settings" && (
        <div className="grid gap-4 sm:grid-cols-3">
          {[{label: "People in your workspace", value: members.length}, {label: "Department teams", value: teams.length}, {label: "Workspace projects", value: projects.length}].map((item) => (
            <div key={item.label} className="metric-card rounded-2xl border border-border bg-card"><p className="text-secondary-foreground">{item.label}</p><p className="mt-2 text-3xl font-semibold">{item.value}</p></div>
          ))}
        </div>
      )}
      {section === "Team" && <div className="task-status-tabs" role="group" aria-label="Team directory view">
        <button type="button" aria-pressed={teamTab === "people"} onClick={() => setTeamTab("people")}>People <span>{members.length}</span></button>
        <button type="button" aria-pressed={teamTab === "departments"} onClick={() => setTeamTab("departments")}>Department teams <span>{teams.length}</span></button>
      </div>}
      {section === "Settings" && <section className="studio-panel p-6"><h2 className="text-lg font-semibold">People & departments</h2><p className="mt-2 text-sm text-muted-foreground">Manage staff and department membership from the Team directory.</p><button type="button" className="studio-button mt-4" onClick={onOpenTeam}>Open Team directory</button></section>}
      {/* TEAM MEMBERS – active / inactive */}
      {section === "Team" && teamTab === "people" && (
        <div className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="task-status-tabs" role="group" aria-label="Member status">
              <button type="button" aria-pressed={peopleFilter === "active"} onClick={() => setPeopleFilter("active")}>
                Active <span>{members.length}</span>
              </button>
              {currentUserRole==="Admin"&&<button type="button" aria-pressed={peopleFilter === "inactive"} onClick={() => setPeopleFilter("inactive")}>
                Inactive <span>{inactiveMembers.length}</span>
              </button>}
            </div>
            <label className="flex h-10 items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm sm:w-72">
              <Search size={15} className="text-muted-foreground" />
              <input
                value={peopleSearch}
                onChange={(e) => setPeopleSearch(e.target.value)}
                placeholder="Search name, email or department"
                aria-label="Search team members"
                className="w-full bg-transparent text-xs font-semibold text-foreground outline-none"
              />
            </label>
          </div>

          {peopleFilter === "inactive" && (
            <p className="text-xs font-medium text-muted-foreground">
              Inactive members cannot sign in. Their projects and history are kept. Reactivate to give access back, or remove the login permanently.
            </p>
          )}

          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border bg-subtle text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    <th className="py-3.5 px-4">NAME</th>
                    <th className="py-3.5 px-4">ACCESS</th>
                    <th className="py-3.5 px-4">DEPARTMENT</th>
                    <th className="py-3.5 px-4">EMAIL</th>
                    <th className="py-3.5 px-4">PROJECTS</th>
                    <th className="py-3.5 px-4">OPEN TASKS</th>
                    {currentUserRole === "Admin" && (
                      <th className="py-3.5 px-4 text-right pr-6">ACTIONS</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-xs font-medium text-foreground">
                  {(peopleFilter === "active" ? members : inactiveMembers)
                    .filter((m) => {
                      const q = peopleSearch.trim().toLowerCase();
                      if (!q) return true;
                      return [m.name, m.email ?? "", departmentOf(m.id)?.name ?? ""]
                        .join(" ")
                        .toLowerCase()
                        .includes(q);
                    })
                    .map((m, idx) => {
                      const stats = getMemberStats(m.id);
                      const dept = departmentOf(m.id);
                      const isInactive = m.active === false;
                      return (
                        <tr key={m.id} className={`transition-colors hover:bg-subtle ${isInactive ? "opacity-70" : ""}`}>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <span className={`grid h-8 w-8 place-items-center rounded-full font-semibold text-xs shadow-2xs ${isInactive ? "bg-muted text-muted-foreground" : getAvatarBg(idx)}`}>
                                {getInitials(m.name)}
                              </span>
                              <div>
                                <p className="font-semibold text-foreground text-sm">{m.name}</p>
                                <p className="text-[11px] text-muted-foreground">{getDisplayRoleTitle(m.role)}</p>
                                {!isInactive && m.id!==selfId && onMessage && <button className="py-1 font-semibold text-primary hover:underline" onClick={()=>onMessage(m.id)}>Message</button>}
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            {isInactive ? (
                              <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold uppercase text-muted-foreground tracking-wide">
                                {m.auth_user_id ? "INACTIVE" : "NO LOGIN"}
                              </span>
                            ) : (
                              getAccessBadge(m.role)
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            {currentUserRole === "Admin" && !isInactive && teamMembershipsLoaded ? (
                              <select
                                aria-label={`Department for ${m.name}`}
                                value={dept?.id ?? ""}
                                onChange={(e) => changeDepartment(m.id, e.target.value)}
                                className="rounded-lg border border-border bg-card px-2 py-1.5 text-xs font-semibold text-foreground outline-none focus:border-red"
                              >
                                <option value="">No department</option>
                                {teams.map((team) => (
                                  <option key={team.id} value={team.id}>{team.name}</option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-secondary-foreground">{dept?.name ?? "—"}</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-muted-foreground font-mono text-xs">{m.email || "No email"}</td>
                          <td className="py-3.5 px-4 font-semibold text-red text-sm">{stats.projectCount}</td>
                          <td className="py-3.5 px-4 font-semibold text-foreground text-sm">{stats.openTaskCount}</td>
                          {currentUserRole === "Admin" && (
                            <td className="py-3.5 px-4 text-right pr-6">
                              <div className="flex items-center justify-end gap-1.5">
                                {!isInactive ? (
                                  <>
                                    <button
                                      onClick={() => resetMemberPassword(m)}
                                      disabled={resettingMemberId === m.id}
                                      className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-amber-soft hover:text-amber disabled:opacity-50"
                                      title="Reset password"
                                      aria-label={`Reset password for ${m.name}`}
                                    >
                                      <KeyRound size={15} />
                                    </button>
                                    <button
                                      onClick={() => {
                                        setEditingMember(m);
                                        setEditForm({ name: m.name, email: m.email ?? "", role: m.role, active: m.active });
                                      }}
                                      className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition"
                                      title="Edit member"
                                      aria-label={`Edit ${m.name}`}
                                    >
                                      <Edit2 size={15} />
                                    </button>
                                    <button
                                      onClick={() => setMemberActive(m, false)}
                                      disabled={statusBusyId === m.id}
                                      className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] font-semibold text-muted-foreground transition hover:border-red-border hover:bg-red-soft hover:text-red disabled:opacity-50"
                                      title="Deactivate (keeps history, blocks sign-in)"
                                    >
                                      <UserX size={13} /> Deactivate
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    {m.auth_user_id && (
                                      <button
                                        onClick={() => setMemberActive(m, true)}
                                        disabled={statusBusyId === m.id}
                                        className="flex items-center gap-1 rounded-lg border border-green-border bg-green-soft px-2 py-1 text-[11px] font-semibold text-green transition disabled:opacity-50"
                                        title="Reactivate"
                                      >
                                        <UserCheck size={13} /> Reactivate
                                      </button>
                                    )}
                                    {m.auth_user_id && (
                                      <button
                                        onClick={() => removeMember(m)}
                                        className="rounded-lg p-1.5 text-muted-foreground hover:bg-red-soft hover:text-red transition"
                                        title="Remove login permanently"
                                        aria-label={`Remove ${m.name}'s login permanently`}
                                      >
                                        <Trash2 size={15} />
                                      </button>
                                    )}
                                    {!m.auth_user_id && (
                                      <span className="text-[11px] text-muted-foreground">Login removed – add again to restore</span>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  {!(peopleFilter === "active" ? members : inactiveMembers).length && (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-sm font-semibold text-muted-foreground">
                        {peopleFilter === "active" ? "No active members." : "No inactive members."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {section === "Settings" && currentUserRole !== "Admin" && <section className="rounded-2xl border border-border bg-card p-6"><h2 className="text-lg font-semibold">Workspace access</h2><p className="mt-2 text-sm text-muted-foreground">Your role is Project Leader. Department configuration and account access are managed by your workspace administrator.</p><button onClick={onOpenTeam} className="mt-4 rounded-xl border border-border px-4 text-sm">View your team</button></section>}
      {/* DEPARTMENT TEAMS */}
      {section === "Team" && teamTab === "departments" && (
        <section className="space-y-4">
          {teamMembershipLoadError && (
            <p role="alert" className="text-xs font-semibold text-red">{teamMembershipLoadError}</p>
          )}
          {currentUserRole === "Admin" && (
            <form onSubmit={createTeam} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4 shadow-xs sm:flex-row sm:items-center">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground sm:w-32">New team</p>
              <input
                required
                aria-label="Department team name"
                placeholder="Team name (e.g. CAD Team)"
                value={teamForm.name}
                onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })}
                className="h-10 flex-1 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground outline-none focus:border-red"
              />
              <select
                aria-label="Department team leader"
                value={teamForm.leaderId}
                onChange={(e) => setTeamForm({ ...teamForm, leaderId: e.target.value })}
                className="h-10 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground outline-none focus:border-red"
              >
                <option value="">Team leader (optional)</option>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>{member.name}</option>
                ))}
              </select>
              <button className="h-10 rounded-xl bg-strong px-4 text-xs font-semibold text-on-strong hover:bg-strong-hover transition">
                <span className="flex items-center gap-1.5"><Plus size={14} /> Create</span>
              </button>
            </form>
          )}

          {teams.length === 0 && (
            <p className="text-sm text-muted-foreground">No department teams yet. An administrator can create one above.</p>
          )}

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {teams.map((team) => {
              const teamPeople = teamMembers
                .filter((item) => item.team_id === team.id)
                .map((item) => ({ item, user: allUsers.find((u) => u.id === item.user_id) }))
                .filter((row) => row.user && row.user.active !== false);
              const unassigned = members.filter((m) => !teamMembers.some((item) => item.user_id === m.id));
              return (
                <div key={team.id} className="flex flex-col rounded-2xl border border-border bg-card p-4 shadow-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-base font-semibold text-foreground">{team.name}</p>
                      <p className="text-xs text-muted-foreground">{teamPeople.length} member{teamPeople.length === 1 ? "" : "s"}</p>
                    </div>
                    {currentUserRole === "Admin" && (
                      <button onClick={() => deleteTeam(team)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-red-soft hover:text-red" title="Delete team" aria-label={`Delete ${team.name}`}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>

                  <label className="mt-3 block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Team leader
                    {currentUserRole === "Admin" ? (
                      <select
                        value={team.leader_id ?? ""}
                        onChange={(e) => changeTeamLeader(team.id, e.target.value)}
                        className="mt-1 h-9 w-full rounded-xl border border-border bg-card px-2 text-xs font-semibold normal-case text-foreground outline-none focus:border-red"
                      >
                        <option value="">Unassigned</option>
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>{m.name}</option>
                        ))}
                      </select>
                    ) : (
                      <p className="mt-1 text-sm font-semibold normal-case text-foreground">
                        {allUsers.find((m) => m.id === team.leader_id)?.name || "Unassigned"}
                      </p>
                    )}
                  </label>

                  <ul className="mt-3 flex-1 divide-y divide-border rounded-xl border border-border">
                    {teamPeople.map(({ item, user }) => (
                      <li key={item.id} className="flex items-center justify-between gap-2 px-3 py-2">
                        <div className="flex items-center gap-2">
                          <span className="grid h-6 w-6 place-items-center rounded-full bg-muted text-[10px] font-semibold text-foreground">{getInitials(user!.name)}</span>
                          <span className="text-xs font-semibold text-foreground">{user!.name}</span>
                          {team.leader_id === user!.id && <span className="rounded bg-purple-soft px-1.5 text-[10px] font-semibold text-purple">LEAD</span>}
                        </div>
                        {currentUserRole === "Admin" && (
                          <button onClick={() => removeFromTeam(item)} className="rounded p-1 text-muted-foreground hover:bg-red-soft hover:text-red" title="Remove from team" aria-label={`Remove ${user!.name} from ${team.name}`}>
                            <X size={13} />
                          </button>
                        )}
                      </li>
                    ))}
                    {!teamPeople.length && <li className="px-3 py-3 text-xs text-muted-foreground">No members yet.</li>}
                  </ul>

                  {currentUserRole === "Admin" && teamMembershipsLoaded && (
                    <select
                      aria-label={`Add member to ${team.name}`}
                      value=""
                      disabled={!unassigned.length}
                      onChange={(e) => e.target.value && changeDepartment(e.target.value, team.id)}
                      className="mt-3 h-9 rounded-xl border border-dashed border-border bg-card px-2 text-xs font-semibold text-foreground outline-none focus:border-red disabled:opacity-50"
                    >
                      <option value="">{unassigned.length ? "+ Add member (unassigned)" : "Everyone is in a department"}</option>
                      {unassigned.map((m) => (
                        <option key={m.id} value={m.id}>{m.name}</option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>

          {(() => {
            const unassigned = members.filter((m) => !teamMembers.some((item) => item.user_id === m.id));
            return teamMembershipsLoaded && unassigned.length > 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-subtle p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Not in any department ({unassigned.length})</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {unassigned.map((m) => (
                    <Pill key={m.id}>{m.name}</Pill>
                  ))}
                </div>
              </div>
            ) : null;
          })()}
        </section>
      )}

      {/* CREATE MEMBER MODAL */}
      {creatingMember && (
        <Modal title="Add team member" onClose={() => setCreatingMember(false)}>
          <div className="w-full max-w-md rounded-3xl bg-card p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
              <div>
                <p className="text-xs font-semibold uppercase text-red">
                  New Account
                </p>
                <h2 className="text-xl font-semibold text-foreground">
                  Add Team Member
                </h2>
              </div>
              <button
                onClick={() => setCreatingMember(false)}
                aria-label="Close add member"
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={createMember} className="space-y-4">
              <label className="block text-xs font-semibold uppercase text-muted-foreground">
                Full Name *
                <input
                  required
                  placeholder="e.g. Daniyal Ahmad"
                  value={memberForm.name}
                  onChange={(e) =>
                    setMemberForm({ ...memberForm, name: e.target.value })
                  }
                  className="mt-1.5 h-11 w-full rounded-xl border border-border px-3 text-sm font-semibold outline-none focus:border-red text-foreground"
                />
              </label>

              <label className="block text-xs font-semibold uppercase text-muted-foreground">
                Email Address *
                <input
                  required
                  type="email"
                  placeholder="e.g. daniyal@redshadowdesigns.com"
                  value={memberForm.email}
                  onChange={(e) =>
                    setMemberForm({ ...memberForm, email: e.target.value })
                  }
                  className="mt-1.5 h-11 w-full rounded-xl border border-border px-3 text-sm font-semibold outline-none focus:border-red text-foreground"
                />
              </label>

              <label className="block text-xs font-semibold uppercase text-muted-foreground">
                Access Level & Role *
                <select
                  value={memberForm.role}
                  onChange={(e) =>
                    setMemberForm({ ...memberForm, role: e.target.value })
                  }
                  className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm font-semibold outline-none focus:border-red text-foreground"
                >
                  <option value="admin">Admin / Studio Lead</option>
                  <option value="project_leader">
                    Project Manager / Leader
                  </option>
                  <option value="team_member">Team Member</option>
                </select>
              </label>

              <div className="flex justify-end gap-3 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setCreatingMember(false)}
                  className="h-10 rounded-xl border border-border px-4 text-xs font-semibold text-foreground"
                >
                  Cancel
                </button>
                <button
                  disabled={submitting}
                  className="h-10 rounded-xl bg-primary px-5 text-xs font-semibold text-on-strong hover:bg-red-strong disabled:opacity-60 transition"
                >
                  {submitting ? "Adding..." : "Add Member"}
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {/* EDIT MEMBER MODAL */}
      {editingMember && (
        <Modal title="Edit team member" onClose={() => setEditingMember(null)}>
          <div className="w-full max-w-md rounded-3xl bg-card p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
              <div>
                <p className="text-xs font-semibold uppercase text-red">
                  Manage Access
                </p>
                <h2 className="text-xl font-semibold text-foreground">
                  Edit Member
                </h2>
              </div>
              <button
                onClick={() => setEditingMember(null)}
                aria-label="Close edit member"
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={updateMember} className="space-y-4">
              <label className="block text-xs font-semibold uppercase text-muted-foreground">
                Full Name
                <input
                  required
                  value={editForm.name}
                  onChange={(e) =>
                    setEditForm({ ...editForm, name: e.target.value })
                  }
                  className="mt-1.5 h-11 w-full rounded-xl border border-border px-3 text-sm font-semibold outline-none focus:border-red text-foreground"
                />
              </label>

              <label className="block text-xs font-semibold uppercase text-muted-foreground">
                Email Address
                <input
                  required
                  type="email"
                  value={editForm.email}
                  onChange={(e) =>
                    setEditForm({ ...editForm, email: e.target.value })
                  }
                  className="mt-1.5 h-11 w-full rounded-xl border border-border px-3 text-sm font-semibold outline-none focus:border-red text-foreground"
                />
                <span className="mt-1 block text-[11px] font-medium normal-case text-muted-foreground">
                  This also changes the login email for linked accounts.
                </span>
              </label>

              <label className="block text-xs font-semibold uppercase text-muted-foreground">
                Access Level
                <select
                  value={editForm.role}
                  onChange={(e) =>
                    setEditForm({ ...editForm, role: e.target.value })
                  }
                  className="mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm font-semibold outline-none focus:border-red text-foreground"
                >
                  <option value="admin">Admin / Studio Lead</option>
                  <option value="project_leader">
                    Project Manager / Leader
                  </option>
                  <option value="team_member">Team Member</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <input
                  type="checkbox"
                  checked={editForm.active}
                  onChange={(e) =>
                    setEditForm({ ...editForm, active: e.target.checked })
                  }
                  className="h-4 w-4 accent-primary"
                />
                Active Account Status
              </label>

              <div className="flex justify-end gap-3 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setEditingMember(null)}
                  disabled={submitting}
                  className="h-10 rounded-xl border border-border px-4 text-xs font-semibold text-foreground"
                >
                  Cancel
                </button>
                <button
                  disabled={submitting}
                  className="h-10 rounded-xl bg-strong px-5 text-xs font-semibold text-on-strong hover:bg-strong-hover transition disabled:opacity-60"
                >
                  {submitting ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
