import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const projectRef = "dyewqcrqbhnbsseigcoa";
const organizationId = "10000000-0000-4000-8000-000000000001";
const instructorPersonId = "63000000-0000-4000-8000-000000000001";
const instructorCertificateId = "63000000-0000-4000-8000-000000000002";
const studentPersonId = "64000000-0000-4000-8000-000000000001";
const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

assert.equal(
  process.env.COURSE_E2E_FIXTURE_RUN,
  "2026-12-14-course-loop",
  "The one-time server fixture gate is not enabled.",
);
assert(apiUrl && serviceRoleKey, "Server Supabase environment is required.");
assert.equal(new URL(apiUrl).hostname, `${projectRef}.supabase.co`, "Unexpected Supabase project.");

const supabase = createClient(apiUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const fixtures = [
  { email: "dispatch@admin", name: "Course E2E Dispatch", role: "dispatch", teachingRole: null },
  { email: "pilot@admin", name: "Course E2E Customer", role: "customer", teachingRole: null },
  { email: "admin@admin", name: "Course E2E School Admin", role: "school_admin", teachingRole: null },
  { email: "fi@admin", name: "Course E2E Instructor", role: "instructor", teachingRole: "instructor" },
  { email: "student@admin", name: "Course E2E Student", role: "student", teachingRole: "student" },
];

async function allAuthUsers() {
  const users = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 1000) return users;
  }
}

const existingByEmail = new Map(
  (await allAuthUsers()).flatMap((user) => user.email ? [[user.email.toLowerCase(), user]] : []),
);
const users = new Map();
for (const fixture of fixtures) {
  const existing = existingByEmail.get(fixture.email);
  const attributes = {
    password: "12345678",
    email_confirm: true,
    user_metadata: { display_name: fixture.name, fixture: "course-e2e-production-server" },
    app_metadata: { fixture: "course-e2e-production-server" },
  };
  const response = existing
    ? await supabase.auth.admin.updateUserById(existing.id, attributes)
    : await supabase.auth.admin.createUser({ email: fixture.email, ...attributes });
  if (response.error) throw response.error;
  users.set(fixture.email, response.data.user);
}

const adminUser = users.get("admin@admin");
const instructorUser = users.get("fi@admin");
const studentUser = users.get("student@admin");
assert(adminUser && instructorUser && studentUser, "Required fixture identities were not created.");

const { error: profileError } = await supabase.from("profiles").upsert(
  fixtures.map((fixture) => ({
    id: users.get(fixture.email).id,
    email: fixture.email,
    display_name: fixture.name,
    role: "user",
  })),
  { onConflict: "id" },
);
if (profileError) throw profileError;

const { error: organizationError } = await supabase.from("organizations").upsert(
  { id: organizationId, name: "PilotSeal Course E2E School", created_by: adminUser.id },
  { onConflict: "id" },
);
if (organizationError) throw organizationError;

const { error: memberError } = await supabase.from("organization_members").upsert(
  fixtures.map((fixture) => ({
    organization_id: organizationId,
    user_id: users.get(fixture.email).id,
    role: fixture.role === "school_admin" ? "organization_admin" : "member",
    teaching_role: fixture.teachingRole,
    student_status: fixture.teachingRole === "student" ? "active" : null,
    added_by: adminUser.id,
  })),
  { onConflict: "organization_id,user_id" },
);
if (memberError) throw memberError;

const { data: roles, error: roleError } = await supabase
  .from("organization_roles")
  .select("id,system_key")
  .eq("organization_id", organizationId);
if (roleError) throw roleError;
const roleIds = new Map(roles.map((role) => [role.system_key, role.id]));
for (const fixture of fixtures) {
  const roleId = roleIds.get(fixture.role);
  assert(roleId, `Missing organization role ${fixture.role}.`);
  const { error } = await supabase
    .from("organization_members")
    .update({ organization_role_id: roleId })
    .eq("organization_id", organizationId)
    .eq("user_id", users.get(fixture.email).id);
  if (error) throw error;
}

for (const person of [
  { id: instructorPersonId, user_id: instructorUser.id, display_name: "Course E2E Instructor" },
  { id: studentPersonId, user_id: studentUser.id, display_name: "Course E2E Student" },
]) {
  const { error } = await supabase.from("saved_people").upsert(
    { ...person, role: "self" },
    { onConflict: "id" },
  );
  if (error) throw error;
}

const { error: certificateError } = await supabase.from("saved_person_certificates").upsert(
  {
    id: instructorCertificateId,
    user_id: instructorUser.id,
    person_id: instructorPersonId,
    certificate_type: "flight_instructor",
    certificate_number: "CFI-COURSE-E2E",
    ratings: ["ASEL"],
    last_event_date: new Date().toISOString().slice(0, 10),
  },
  { onConflict: "id" },
);
if (certificateError) throw certificateError;

for (const [userId, personId] of [
  [instructorUser.id, instructorPersonId],
  [studentUser.id, studentPersonId],
]) {
  const { error } = await supabase.from("profiles").update({ self_person_id: personId }).eq("id", userId);
  if (error) throw error;
}

const { data: course, error: courseError } = await supabase
  .from("training_courses")
  .select("id")
  .eq("stable_key", "usats.instrument-rating-airplane-single-engine-land.rev-0")
  .single();
if (courseError) throw courseError;
const { error: assignmentError } = await supabase.from("organization_training_courses").upsert(
  { organization_id: organizationId, course_id: course.id, enabled: true },
  { onConflict: "organization_id,course_id" },
);
if (assignmentError) throw assignmentError;

const [{ count: memberCount }, { count: courseCount }] = await Promise.all([
  supabase.from("organization_members").select("user_id", { count: "exact", head: true }).eq("organization_id", organizationId),
  supabase.from("organization_training_courses").select("course_id", { count: "exact", head: true }).eq("organization_id", organizationId).eq("enabled", true),
]);
assert.equal(memberCount, 5, "The fixture organization must contain exactly five members.");
assert.equal(courseCount, 1, "The fixture organization must contain exactly one enabled course.");
console.log(JSON.stringify({ organization_id: organizationId, users: users.size, members: memberCount, roles: roleIds.size, identities: 2, enabled_courses: courseCount }));
