"use client";

import { useEffect, useMemo, useState } from "react";

import { CompactButton, ConfirmDialog, DetailDrawer, EmptyState } from "@/components/admin/AdminConsole";
import { useOrganization } from "@/components/organizations/OrganizationProvider";
import {
  deleteOrganizationCustomRole,
  fetchOrganizationCustomRoles,
  fetchOrganizationMembers,
  fetchOrganizationRoleAssignments,
  hasOrganizationPermission,
  ORGANIZATION_PERMISSIONS,
  saveOrganizationCustomRole,
  setOrganizationMemberCustomRole,
  type OrganizationCustomRole,
  type OrganizationMember,
  type OrganizationPermission,
} from "@/lib/organizations";

const permissionLabels: Record<OrganizationPermission, { label: string; group: string }> = {
  members: { label: "Manage people", group: "School" },
  roles_manage: { label: "Manage roles", group: "School" },
  fleet: { label: "Manage aircraft", group: "School" },
  notifications: { label: "Publish notifications", group: "School" },
  audit: { label: "View audit activity", group: "School" },
  endorsements: { label: "Manage endorsements", group: "Records" },
  course_catalog_view: { label: "View course catalog", group: "Courses" },
  course_catalog_manage: { label: "Manage course catalog", group: "Courses" },
  course_enrollment_view: { label: "View enrollments", group: "Courses" },
  course_enrollment_manage: { label: "Manage enrollments", group: "Courses" },
  course_schedule_view: { label: "View course schedule", group: "Scheduling" },
  course_schedule_manage: { label: "Manage course schedule", group: "Scheduling" },
  training_records_view: { label: "View training records", group: "Records" },
  training_records_manage: { label: "Manage training records", group: "Records" },
};

type EditorDraft = {
  id: string;
  name: string;
  description: string;
  permissions: OrganizationPermission[];
  systemKey: OrganizationCustomRole["system_key"];
};

const emptyDraft = (): EditorDraft => ({ id: "", name: "", description: "", permissions: [], systemKey: null });
const memberName = (member: OrganizationMember) => member.display_name?.trim() || member.email;

export default function OrganizationRolePermissions() {
  const { activeOrganization, refreshOrganizations } = useOrganization();
  const canConfigure = hasOrganizationPermission(activeOrganization, "roles_manage");
  const [open, setOpen] = useState(false);
  const [screen, setScreen] = useState<"roles" | "editor" | "assignments">("roles");
  const [roles, setRoles] = useState<OrganizationCustomRole[]>([]);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [assignments, setAssignments] = useState<Map<string, string>>(new Map());
  const [draft, setDraft] = useState<EditorDraft>(emptyDraft);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [confirmSave, setConfirmSave] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<OrganizationCustomRole | null>(null);

  async function reload() {
    if (!activeOrganization?.id || !canConfigure) return;
    setLoading(true);
    setStatus("");
    try {
      const [nextRoles, nextMembers, nextAssignments] = await Promise.all([
        fetchOrganizationCustomRoles(activeOrganization.id),
        fetchOrganizationMembers(activeOrganization.id),
        fetchOrganizationRoleAssignments(activeOrganization.id),
      ]);
      setRoles(nextRoles);
      setMembers(nextMembers);
      setAssignments(nextAssignments);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to load roles.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeOrganization?.id]);

  const permissionGroups = useMemo(() => {
    const groups = new Map<string, OrganizationPermission[]>();
    for (const permission of ORGANIZATION_PERMISSIONS) {
      const group = permissionLabels[permission].group;
      groups.set(group, [...(groups.get(group) ?? []), permission]);
    }
    return Array.from(groups.entries());
  }, []);

  if (!canConfigure) return null;

  function editRole(role: OrganizationCustomRole) {
    setDraft({ id: role.id, name: role.name, description: role.description, permissions: role.permissions, systemKey: role.system_key });
    setStatus("");
    setScreen("editor");
  }

  function backOneLevel() {
    if (busy) return;
    if (screen !== "roles") {
      setScreen("roles");
      setDraft(emptyDraft());
      setStatus("");
      return;
    }
    setOpen(false);
  }

  function togglePermission(permission: OrganizationPermission) {
    setDraft((current) => ({
      ...current,
      permissions: current.permissions.includes(permission)
        ? current.permissions.filter((item) => item !== permission)
        : [...current.permissions, permission],
    }));
  }

  async function saveRole() {
    if (!activeOrganization?.id || !draft.name.trim()) return;
    setBusy(true);
    setStatus("");
    try {
      await saveOrganizationCustomRole({
        organizationId: activeOrganization.id,
        roleId: draft.id || undefined,
        name: draft.name,
        description: draft.description,
        permissions: draft.permissions,
      });
      await Promise.all([reload(), refreshOrganizations()]);
      setScreen("roles");
      setDraft(emptyDraft());
      setStatus("Role saved.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to save role.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteRole(role: OrganizationCustomRole) {
    if (!activeOrganization?.id) return;
    setBusy(true);
    setStatus("");
    try {
      await deleteOrganizationCustomRole(activeOrganization.id, role.id);
      await reload();
      setStatus("Role deleted.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to delete role.");
    } finally {
      setBusy(false);
    }
  }

  async function assignRole(userId: string, roleId: string) {
    if (!activeOrganization?.id || !roleId) return;
    const previous = assignments.get(userId) ?? "";
    setAssignments((current) => new Map(current).set(userId, roleId));
    setBusy(true);
    setStatus("");
    try {
      await setOrganizationMemberCustomRole(activeOrganization.id, userId, roleId);
      await refreshOrganizations();
      setStatus("Member role updated.");
    } catch (error) {
      setAssignments((current) => new Map(current).set(userId, previous));
      setStatus(error instanceof Error ? error.message : "Unable to assign role.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-950 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]" aria-label="Manage organization roles" title="Manage organization roles" onClick={() => { setOpen(true); setScreen("roles"); }}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 translate-y-[0.125em]" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6l-.08.08h-4l-.08-.08a1.7 1.7 0 0 0-1-.6 1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1l-.08-.08v-4L4 9.84a1.7 1.7 0 0 0 .6-1 1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6l.08-.08h4l.08.08a1.7 1.7 0 0 0 1 .6 1.7 1.7 0 0 0 1.88-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.4 9c.08.37.3.72.6 1l.08.08v4L20 14a1.7 1.7 0 0 0-.6 1Z"/></svg>
      </button>

      <DetailDrawer open={open} onClose={backOneLevel} title={screen === "editor" ? (draft.id ? "Edit role" : "New role") : screen === "assignments" ? "Member roles" : "Roles & permissions"}>
        {status ? <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700 [corner-shape:squircle]" role="status">{status}</p> : null}

        {screen === "roles" ? <div className="grid gap-3">
          <div className="flex justify-end gap-2"><CompactButton type="button" onClick={() => setScreen("assignments")}>Member roles</CompactButton><button type="button" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-blue-600 text-white transition-colors hover:bg-blue-700 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]" aria-label="Create role" title="Create role" onClick={() => { setDraft(emptyDraft()); setStatus(""); setScreen("editor"); }}>+</button></div>
          {loading ? <p className="py-8 text-center text-sm text-slate-500">Loading…</p> : null}
          {!loading && !roles.length ? <EmptyState title="No roles" /> : null}
          <ul className="grid gap-2" aria-label="Organization roles">{roles.map((role) => <li key={role.id} className="rounded-xl border border-slate-200 bg-white p-3 [corner-shape:squircle]"><div className="flex items-start justify-between gap-3"><button type="button" className="min-w-0 flex-1 cursor-pointer text-left focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)]" onClick={() => editRole(role)}><span className="block truncate text-sm font-semibold text-slate-950">{role.name}</span><span className="mt-0.5 block text-xs text-slate-500">{role.permissions.length} permissions · {role.member_count} members</span></button>{!role.system_key ? <button type="button" className="h-8 w-8 cursor-pointer rounded-lg text-rose-700 hover:bg-rose-50" aria-label={`Delete ${role.name}`} title={`Delete ${role.name}`} onClick={() => setConfirmDelete(role)}>×</button> : null}</div></li>)}</ul>
        </div> : null}

        {screen === "assignments" ? <div className="grid gap-2">{members.map((member) => <label key={member.user_id} className="grid gap-1 border-b border-slate-200 py-2 text-xs font-semibold text-slate-700"><span>{memberName(member)}</span>{member.member_role === "owner" ? <span className="font-normal text-slate-500">Owner · all permissions</span> : <select className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal text-slate-950 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]" aria-label={`${memberName(member)} role`} disabled={busy} value={assignments.get(member.user_id) ?? ""} onChange={(event) => void assignRole(member.user_id, event.target.value)}><option value="" disabled>Select role</option>{roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select>}</label>)}<div className="mt-3 flex justify-end"><CompactButton type="button" onClick={backOneLevel}>Back</CompactButton></div></div> : null}

        {screen === "editor" ? <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); setConfirmSave(true); }}><label className="grid gap-1 text-xs font-semibold text-slate-700">Role name<input required maxLength={80} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]" value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}/></label><label className="grid gap-1 text-xs font-semibold text-slate-700">Description<textarea maxLength={500} rows={2} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-950 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]" value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))}/></label>{permissionGroups.map(([group, permissions]) => <fieldset key={group} className="grid gap-1"><legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{group}</legend>{permissions.map((permission) => <label key={permission} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-slate-50 [corner-shape:squircle]"><input type="checkbox" className="h-4 w-4 accent-blue-600" checked={draft.permissions.includes(permission)} onChange={() => togglePermission(permission)}/><span className="text-sm text-slate-800">{permissionLabels[permission].label}</span></label>)}</fieldset>)}<div className="flex justify-end gap-2 border-t border-slate-200 pt-4"><CompactButton type="button" disabled={busy} onClick={backOneLevel}>Cancel</CompactButton><CompactButton type="submit" tone="primary" disabled={busy || !draft.name.trim()}>Apply</CompactButton></div></form> : null}
      </DetailDrawer>

      <ConfirmDialog open={confirmSave} title="Apply role permissions?" description="Members assigned to this role will use the selected permissions immediately." confirmLabel="Apply permissions" busy={busy} onCancel={() => setConfirmSave(false)} onConfirm={() => { setConfirmSave(false); void saveRole(); }}/>
      <ConfirmDialog open={Boolean(confirmDelete)} title="Delete role?" description={confirmDelete ? `${confirmDelete.name} can only be deleted when no members use it.` : ""} confirmLabel="Delete role" destructive busy={busy} onCancel={() => setConfirmDelete(null)} onConfirm={() => { const role = confirmDelete; setConfirmDelete(null); if (role) void deleteRole(role); }}/>
    </>
  );
}
