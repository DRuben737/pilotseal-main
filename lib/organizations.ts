import { getSupabaseClient } from "@/lib/supabase";

export type OrganizationRole = "owner" | "organization_admin" | "member" | "platform_admin";
export type OrganizationTeachingRole = "instructor" | "student";
export type OrganizationStudentStatus = "active" | "inactive";
export const ORGANIZATION_PERMISSIONS = [
  "members", "fleet", "endorsements", "notifications", "audit", "roles_manage",
  "course_catalog_view", "course_catalog_manage",
  "course_enrollment_view", "course_enrollment_manage",
  "course_schedule_view", "course_schedule_manage",
  "training_records_view", "training_records_manage",
] as const;
export type OrganizationPermission = (typeof ORGANIZATION_PERMISSIONS)[number];

export type Organization = {
  id: string;
  name: string;
  member_role: OrganizationRole;
  teaching_role: OrganizationTeachingRole | null;
  permissions: OrganizationPermission[];
  created_at: string;
};

export type ManagedStudentProfile = {
  student_user_id: string;
  formal_name: string;
  account_nickname: string;
  certificate_id: string | null;
  certificate_number: string | null;
  certificate_level: "Student" | "Private" | "Commercial" | "ATP" | null;
  ratings: string[];
  additional_privileges: string[];
  issue_date: string | null;
  notes: string | null;
  updated_at: string | null;
};

export type OrganizationMember = {
  user_id: string;
  email: string;
  display_name: string | null;
  member_role: Exclude<OrganizationRole, "platform_admin">;
  teaching_role: OrganizationTeachingRole | null;
  student_status: OrganizationStudentStatus;
  permissions: OrganizationPermission[];
  created_at: string;
};

export type OrganizationStudent = {
  student_user_id: string;
  person_id: string | null;
  saved_person_id: string | null;
  formal_name: string | null;
  account_nickname: string;
  effective_certificate_number: string | null;
  certificate_source: "canonical_profile" | "student_account" | "saved_people" | "missing" | "conflict";
  endorsement_ready: boolean;
  certificate_conflict: boolean;
};

export type OrganizationPersonStatus = "pending" | "linked" | "left";

export type OrganizationPerson = {
  id: string;
  organization_id: string;
  email: string;
  organization_display_name: string | null;
  profile_display_name: string | null;
  teaching_role: OrganizationTeachingRole | null;
  internal_id: string | null;
  notes: string | null;
  user_id: string | null;
  status: OrganizationPersonStatus;
  member_role: Exclude<OrganizationRole, "platform_admin"> | null;
  created_at: string;
  linked_at: string | null;
};

export type AvailableOrganization = {
  person_id: string;
  organization_id: string;
  organization_name: string;
  organization_display_name: string | null;
  teaching_role: OrganizationTeachingRole | null;
  internal_id: string | null;
  added_at: string;
};

export type OrganizationMemberInvitation = {
  id: string;
  organization_person_id: string;
  invited_email: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  invited_at: string;
  expires_at: string;
  accepted_at: string | null;
  assigned_instructor_user_id: string | null;
  assigned_instructor_name: string | null;
  assigned_saved_person_id: string | null;
};

export type OrganizationInvitationPreview = {
  organization_name: string;
  invited_email: string;
  display_name: string | null;
  teaching_role: OrganizationTeachingRole | null;
  status: "pending" | "accepted" | "revoked" | "expired";
  expires_at: string;
  assigned_instructor_name: string | null;
};

export type OrganizationInvitationCreation = {
  invitation_id: string;
  organization_person_id: string;
  invited_email: string;
  invite_token: string;
  expires_at: string;
  assigned_instructor_user_id: string | null;
  assigned_saved_person_id: string | null;
  email_sent: boolean;
  email_error_code: string | null;
};

export const ACTIVE_ORGANIZATION_STORAGE_KEY = "pilotseal.activeOrganizationId";

export async function fetchUserOrganizations(): Promise<Organization[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("get_my_organizations");

  if (error) {
    if (isMissingOrganizationSchema(error)) {
      return [] as Organization[];
    }
    throw error;
  }

  return ((data ?? []) as unknown[]).map(normalizeOrganization);
}

export async function fetchOrganizationMembers(organizationId: string): Promise<OrganizationMember[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("list_organization_members", {
    p_organization_id: organizationId,
  });

  if (error) {
    throw error;
  }

  return ((data ?? []) as unknown[]).map(normalizeOrganizationMember);
}

export async function fetchOrganizationPeople(organizationId: string): Promise<OrganizationPerson[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("list_organization_people", {
    p_organization_id: organizationId,
  });
  if (error) throw error;
  return ((data ?? []) as unknown[]).map(normalizeOrganizationPerson);
}

export async function fetchManagedStudentProfile(
  studentUserId: string,
  organizationId: string | null,
): Promise<ManagedStudentProfile> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("get_managed_student_profile", {
    p_student_user_id: studentUserId,
    p_organization_id: organizationId,
  });
  if (error) throw error;
  const record = (((data ?? []) as unknown[])[0] ?? {}) as Record<string, unknown>;
  return {
    student_user_id: String(record.student_user_id ?? studentUserId),
    formal_name: String(record.formal_name ?? ""),
    account_nickname: String(record.account_nickname ?? "Linked account"),
    certificate_id: typeof record.certificate_id === "string" ? record.certificate_id : null,
    certificate_number: typeof record.certificate_number === "string" ? record.certificate_number : null,
    certificate_level: typeof record.certificate_level === "string"
      ? record.certificate_level as ManagedStudentProfile["certificate_level"]
      : null,
    ratings: Array.isArray(record.ratings) ? record.ratings.map(String) : [],
    additional_privileges: Array.isArray(record.additional_privileges)
      ? record.additional_privileges.map(String)
      : [],
    issue_date: typeof record.issue_date === "string" ? record.issue_date : null,
    notes: typeof record.notes === "string" ? record.notes : null,
    updated_at: typeof record.updated_at === "string" ? record.updated_at : null,
  };
}

export async function saveManagedStudentProfile(input: {
  studentUserId: string;
  organizationId: string | null;
  formalName: string;
  certificateId?: string | null;
  certificateNumber?: string | null;
  certificateLevel?: ManagedStudentProfile["certificate_level"];
  ratings?: string[];
  additionalPrivileges?: string[];
  issueDate?: string | null;
  notes?: string | null;
}) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("save_managed_student_profile", {
    p_student_user_id: input.studentUserId,
    p_organization_id: input.organizationId,
    p_formal_name: input.formalName.trim(),
    p_certificate_id: input.certificateId ?? null,
    p_certificate_number: input.certificateNumber?.trim() || null,
    p_certificate_level: input.certificateLevel ?? null,
    p_ratings: input.ratings ?? [],
    p_additional_privileges: input.additionalPrivileges ?? [],
    p_issue_date: input.issueDate || null,
    p_notes: input.notes?.trim() || null,
  });
  if (error) throw error;
  return data as string | null;
}

export async function addOrganizationPerson(input: {
  organizationId: string;
  email: string;
  displayName?: string;
  teachingRole?: OrganizationTeachingRole | null;
  internalId?: string;
  notes?: string;
}) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("add_organization_person", {
    p_organization_id: input.organizationId,
    p_email: input.email.trim(),
    p_display_name: input.displayName?.trim() || null,
    p_teaching_role: input.teachingRole ?? null,
    p_internal_id: input.internalId?.trim() || null,
    p_notes: input.notes?.trim() || null,
  });
  if (error) throw error;
  return data as unknown as OrganizationPerson;
}

export async function createOrganizationMemberInvitation(input: {
  organizationId: string;
  email: string;
  displayName: string;
  teachingRole: OrganizationTeachingRole;
  assignedInstructorUserId: string | null;
  savedPersonId?: string | null;
}) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke("organization-invitation-email", {
    body: {
      organizationId: input.organizationId,
      email: input.email.trim(),
      displayName: input.displayName.trim(),
      teachingRole: input.teachingRole,
      assignedInstructorUserId: input.assignedInstructorUserId,
      savedPersonId: input.savedPersonId ?? null,
    },
  });
  if (error) throw error;
  const invitation = data?.invitation as Omit<OrganizationInvitationCreation, "email_sent" | "email_error_code"> | undefined;
  if (!invitation) return null;
  return {
    ...invitation,
    email_sent: data?.email_sent === true,
    email_error_code: typeof data?.email_error_code === "string" ? data.email_error_code : null,
  } satisfies OrganizationInvitationCreation;
}

export async function fetchOrganizationMemberInvitations(organizationId: string) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("list_organization_member_invitations_v2", {
    p_organization_id: organizationId,
  });
  if (error) throw error;
  return (data ?? []) as OrganizationMemberInvitation[];
}

export async function fetchOrganizationInvitation(token: string) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("get_organization_invitation_v2", { p_token: token });
  if (error) throw error;
  return ((data ?? [])[0] ?? null) as OrganizationInvitationPreview | null;
}

export async function acceptOrganizationMemberInvitation(token: string) {
  const supabase = getSupabaseClient();
  let lastError: unknown;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data, error } = await supabase.rpc("accept_organization_member_invitation", { p_token: token });
    if (!error) return data as string;

    lastError = error;
    if (!isTransientOrganizationJoinError(error) || attempt === 2) throw error;
    await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
  }

  throw lastError;
}

function isTransientOrganizationJoinError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const value = error as Record<string, unknown>;
  const message = [value.code, value.message, value.details, value.hint]
    .filter((part) => typeof part === "string")
    .join(" ");
  return /\b(?:502|503|504)\b|gateway|upstream|timed?\s*out|temporar(?:y|ily)|connection/i.test(message);
}

export async function registerFromOrganizationInvitation(input: {
  inviteToken: string;
  password: string;
}) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke("organization-invitation-register", {
    body: input,
  });
  if (error) {
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      const payload = await response.clone().json().catch(() => null) as { error?: string } | null;
      if (payload?.error) throw new Error(payload.error);
    }
    throw error;
  }
  if (!data?.created) throw new Error(data?.error || "Unable to create the invited account.");
  return data as { created: true; email: string; userId: string };
}

export async function revokeOrganizationMemberInvitation(invitationId: string) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc("revoke_organization_member_invitation", {
    p_invitation_id: invitationId,
  });
  if (error) throw error;
}

export async function updateOrganizationPerson(input: {
  personId: string;
  displayName?: string;
  teachingRole?: OrganizationTeachingRole | null;
  internalId?: string;
  notes?: string;
}) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("update_organization_person", {
    p_person_id: input.personId,
    p_display_name: input.displayName?.trim() || null,
    p_teaching_role: input.teachingRole ?? null,
    p_internal_id: input.internalId?.trim() || null,
    p_notes: input.notes?.trim() || null,
  });
  if (error) throw error;
  return data as unknown as OrganizationPerson;
}

export async function archivePendingOrganizationPerson(personId: string) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc("archive_pending_organization_person", {
    p_person_id: personId,
  });
  if (error) throw error;
}

export async function fetchAvailableOrganizations(): Promise<AvailableOrganization[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("list_my_available_organizations");
  if (error) throw error;
  return ((data ?? []) as unknown[]).map(normalizeAvailableOrganization);
}

export async function claimOrganizationPerson(personId: string) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc("claim_organization_person", {
    p_person_id: personId,
  });
  if (error) throw error;
}

export async function addOrganizationMemberByEmail(organizationId: string, email: string) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc("add_organization_member_by_email", {
    p_organization_id: organizationId,
    p_email: email.trim(),
  });

  if (error) {
    throw error;
  }
}

export async function setOrganizationMemberRole(
  organizationId: string,
  userId: string,
  role: "organization_admin" | "member"
) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc("set_organization_member_role", {
    p_organization_id: organizationId,
    p_user_id: userId,
    p_role: role,
  });

  if (error) {
    throw error;
  }
}

export type OrganizationRolePermissionSettings = {
  role: "organization_admin" | "member";
  permissions: OrganizationPermission[];
  updated_at: string;
};

export type OrganizationCustomRole = {
  id: string;
  name: string;
  description: string;
  permissions: OrganizationPermission[];
  system_key: "school_admin" | "dispatch" | "instructor" | "student" | "customer" | null;
  member_count: number;
  updated_at: string;
};

export async function fetchOrganizationCustomRoles(organizationId: string) {
  const { data, error } = await getSupabaseClient().rpc("list_organization_roles", {
    p_organization_id: organizationId,
  });
  if (error) throw error;
  return ((data ?? []) as Array<Record<string, unknown>>).map((record) => ({
    id: String(record.id ?? ""),
    name: String(record.name ?? ""),
    description: String(record.description ?? ""),
    permissions: normalizeOrganizationPermissions(record.permissions),
    system_key: typeof record.system_key === "string"
      ? record.system_key as OrganizationCustomRole["system_key"]
      : null,
    member_count: Number(record.member_count ?? 0),
    updated_at: String(record.updated_at ?? ""),
  })) satisfies OrganizationCustomRole[];
}

export async function saveOrganizationCustomRole(input: {
  organizationId: string;
  roleId?: string;
  name: string;
  description: string;
  permissions: OrganizationPermission[];
}) {
  const { data, error } = await getSupabaseClient().rpc("save_organization_role", {
    p_organization_id: input.organizationId,
    p_role_id: input.roleId || null,
    p_name: input.name,
    p_description: input.description,
    p_permissions: normalizeOrganizationPermissions(input.permissions),
  });
  if (error) throw error;
  return String(data ?? "");
}

export async function deleteOrganizationCustomRole(organizationId: string, roleId: string) {
  const { error } = await getSupabaseClient().rpc("delete_organization_role", {
    p_organization_id: organizationId,
    p_role_id: roleId,
  });
  if (error) throw error;
}

export async function fetchOrganizationRoleAssignments(organizationId: string) {
  const { data, error } = await getSupabaseClient().rpc("list_organization_role_assignments", {
    p_organization_id: organizationId,
  });
  if (error) throw error;
  return new Map(((data ?? []) as Array<Record<string, unknown>>).map((record) => [
    String(record.user_id ?? ""),
    typeof record.role_id === "string" ? record.role_id : "",
  ]));
}

export async function setOrganizationMemberCustomRole(
  organizationId: string,
  userId: string,
  roleId: string,
) {
  const { error } = await getSupabaseClient().rpc("set_organization_member_custom_role", {
    p_organization_id: organizationId,
    p_user_id: userId,
    p_role_id: roleId,
  });
  if (error) throw error;
}

export async function fetchOrganizationRolePermissions(organizationId: string) {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("list_organization_role_permissions", {
    p_organization_id: organizationId,
  });
  if (error) throw error;
  return ((data ?? []) as Array<Record<string, unknown>>).map((record) => ({
    role: record.role === "organization_admin" ? "organization_admin" : "member",
    permissions: normalizeOrganizationPermissions(record.permissions),
    updated_at: String(record.updated_at ?? ""),
  })) satisfies OrganizationRolePermissionSettings[];
}

export async function setOrganizationRolePermissions(
  organizationId: string,
  role: "organization_admin" | "member",
  permissions: OrganizationPermission[]
) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc("set_organization_role_permissions", {
    p_organization_id: organizationId,
    p_role: role,
    p_permissions: normalizeOrganizationPermissions(permissions),
  });
  if (error) throw error;
}

export async function setOrganizationMemberTeachingRole(
  organizationId: string,
  userId: string,
  teachingRole: OrganizationTeachingRole | null
) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc("set_organization_member_teaching_role", {
    p_organization_id: organizationId,
    p_user_id: userId,
    p_teaching_role: teachingRole,
  });
  if (error) throw error;
}

export async function setOrganizationStudentStatus(
  organizationId: string,
  userId: string,
  status: OrganizationStudentStatus
) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc("set_organization_student_status", {
    p_organization_id: organizationId,
    p_user_id: userId,
    p_status: status,
  });
  if (error) throw error;
}

export async function fetchOrganizationStudents(organizationId: string): Promise<OrganizationStudent[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc("list_organization_students", {
    p_organization_id: organizationId,
  });
  if (error) throw error;
  return ((data ?? []) as Array<Record<string, unknown>>).map((record) => ({
    student_user_id: String(record.student_user_id ?? ""),
    person_id: typeof record.person_id === "string" ? record.person_id : null,
    saved_person_id: typeof record.saved_person_id === "string" ? record.saved_person_id : null,
    formal_name: typeof record.formal_name === "string" ? record.formal_name : null,
    account_nickname: String(record.account_nickname ?? "Unknown user"),
    effective_certificate_number:
      typeof record.effective_certificate_number === "string" ? record.effective_certificate_number : null,
    certificate_source: String(record.certificate_source ?? "missing") as OrganizationStudent["certificate_source"],
    endorsement_ready: Boolean(record.endorsement_ready),
    certificate_conflict: Boolean(record.certificate_conflict),
  }));
}

export async function removeOrganizationMember(organizationId: string, userId: string) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc("remove_organization_member", {
    p_organization_id: organizationId,
    p_user_id: userId,
  });

  if (error) {
    throw error;
  }
}

export async function leaveOrganization(organizationId: string, reason?: string) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc("leave_organization", {
    p_organization_id: organizationId,
    p_reason: reason?.trim() || null,
  });
  if (error) throw error;
}

export async function transferOrganizationOwnership(organizationId: string, userId: string) {
  const supabase = getSupabaseClient();
  const { error } = await supabase.rpc("transfer_organization_ownership", {
    p_organization_id: organizationId,
    p_new_owner_user_id: userId,
  });

  if (error) {
    throw error;
  }
}

export function canManageOrganization(role: OrganizationRole | null | undefined) {
  return role === "owner" || role === "organization_admin" || role === "platform_admin";
}

export function canManageOrganizationAdmins(role: OrganizationRole | null | undefined) {
  return role === "owner" || role === "platform_admin";
}

export function hasOrganizationPermission(
  organization: Pick<Organization, "member_role" | "permissions"> | null | undefined,
  permission: OrganizationPermission
) {
  if (!organization) return false;
  if (organization.member_role === "owner" || organization.member_role === "platform_admin") {
    return true;
  }
  if (organization.member_role === "organization_admin" && (permission === "fleet" || permission === "endorsements")) {
    return true;
  }
  if (organization.member_role === "member" && permission === "fleet") {
    return false;
  }
  return organization.permissions.includes(permission);
}

export function normalizeOrganizationPermissions(value: unknown): OrganizationPermission[] {
  if (!Array.isArray(value)) return [];
  const selected = new Set(value.filter((item): item is OrganizationPermission => (
    typeof item === "string" && ORGANIZATION_PERMISSIONS.includes(item as OrganizationPermission)
  )));
  return ORGANIZATION_PERMISSIONS.filter((permission) => selected.has(permission));
}

function normalizeOrganization(value: unknown): Organization {
  const record = (value ?? {}) as Record<string, unknown>;
  return {
    id: String(record.id ?? ""),
    name: String(record.name ?? ""),
    member_role: String(record.member_role ?? "member") as OrganizationRole,
    teaching_role:
      record.teaching_role === "instructor" || record.teaching_role === "student"
        ? record.teaching_role
        : null,
    permissions: normalizeOrganizationPermissions(record.permissions),
    created_at: String(record.created_at ?? ""),
  };
}

function normalizeOrganizationMember(value: unknown): OrganizationMember {
  const record = (value ?? {}) as Record<string, unknown>;
  return {
    user_id: String(record.user_id ?? ""),
    email: String(record.email ?? ""),
    display_name:
      typeof record.display_name === "string" && record.display_name.trim()
        ? record.display_name.trim()
        : null,
    member_role: String(record.member_role ?? "member") as OrganizationMember["member_role"],
    teaching_role:
      record.teaching_role === "instructor" || record.teaching_role === "student"
        ? record.teaching_role
        : null,
    student_status: record.student_status === "inactive" ? "inactive" : "active",
    permissions: normalizeOrganizationPermissions(record.permissions),
    created_at: String(record.created_at ?? ""),
  };
}

function normalizeOrganizationPerson(value: unknown): OrganizationPerson {
  const record = (value ?? {}) as Record<string, unknown>;
  return {
    id: String(record.id ?? ""),
    organization_id: String(record.organization_id ?? ""),
    email: String(record.email ?? ""),
    organization_display_name: optionalText(record.organization_display_name),
    profile_display_name: optionalText(record.profile_display_name),
    teaching_role:
      record.teaching_role === "instructor" || record.teaching_role === "student"
        ? record.teaching_role
        : null,
    internal_id: optionalText(record.internal_id),
    notes: optionalText(record.notes),
    user_id: optionalText(record.user_id),
    status:
      record.status === "linked" || record.status === "left"
        ? record.status
        : "pending",
    member_role:
      record.member_role === "owner" ||
      record.member_role === "organization_admin" ||
      record.member_role === "member"
        ? record.member_role
        : null,
    created_at: String(record.created_at ?? ""),
    linked_at: optionalText(record.linked_at),
  };
}

function normalizeAvailableOrganization(value: unknown): AvailableOrganization {
  const record = (value ?? {}) as Record<string, unknown>;
  return {
    person_id: String(record.person_id ?? ""),
    organization_id: String(record.organization_id ?? ""),
    organization_name: String(record.organization_name ?? ""),
    organization_display_name: optionalText(record.organization_display_name),
    teaching_role:
      record.teaching_role === "instructor" || record.teaching_role === "student"
        ? record.teaching_role
        : null,
    internal_id: optionalText(record.internal_id),
    added_at: String(record.added_at ?? ""),
  };
}

function optionalText(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function isMissingOrganizationSchema(error: { code?: string; message?: string }) {
  const message = String(error.message ?? "").toLowerCase();
  return error.code === "PGRST202" || message.includes("get_my_organizations");
}
