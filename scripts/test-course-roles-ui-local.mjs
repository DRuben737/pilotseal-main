import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

const root = process.cwd();
const appUrl = process.env.CONSOLE_APP_URL ?? "http://127.0.0.1:3000";
const playwrightPath = process.env.CONSOLE_PLAYWRIGHT_PATH;
const localHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const isLocal = (value) => localHosts.has(new URL(value).hostname);

assert(isLocal(appUrl), "Course role E2E requires a local app URL.");
assert(playwrightPath, "Set CONSOLE_PLAYWRIGHT_PATH to a local Playwright installation.");
execFileSync(process.execPath, ["scripts/assert-local-targets.mjs"], { stdio: "pipe" });

const rawStatus = execFileSync(
  "./node_modules/.bin/supabase",
  ["status", "--network-id", "pilotseal-local", "--output", "env"],
  { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
const localEnv = Object.fromEntries(rawStatus.split(/\r?\n/u).flatMap((line) => {
  const match = line.match(/^([A-Z0-9_]+)=["']?(.*?)["']?$/u);
  return match ? [[match[1], match[2]]] : [];
}));
assert(localEnv.API_URL && isLocal(localEnv.API_URL), "Course role E2E requires local Supabase.");
assert(localEnv.ANON_KEY ?? localEnv.PUBLISHABLE_KEY, "Local Supabase anon key is required.");

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };
const newClient = () => createClient(
  localEnv.API_URL,
  localEnv.ANON_KEY ?? localEnv.PUBLISHABLE_KEY,
  clientOptions,
);

async function signIn(email) {
  const client = newClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password: "12345678" });
  if (error) throw new Error(`${email} could not sign in: ${error.message}`);
  assert(data.session, `${email} receives a local session`);
  return { client, session: data.session };
}

async function rpc(client, name, parameters = {}) {
  const { data, error } = await client.rpc(name, parameters);
  if (error) throw new Error(`${name} failed: ${error.message}`);
  return data;
}

async function expectDenied(client, name, parameters) {
  const { error } = await client.rpc(name, parameters);
  assert(error, `${name} must be denied`);
  assert(
    error.code === "42501" || /permission|required|access/i.test(error.message),
    `${name} fails for a permission reason, received ${error.code}: ${error.message}`,
  );
}

const accounts = Object.fromEntries(await Promise.all([
  ["dispatch", "dispatch@admin"],
  ["customer", "pilot@admin"],
  ["admin", "admin@admin"],
  ["instructor", "fi@admin"],
  ["student", "student@admin"],
].map(async ([role, email]) => [role, await signIn(email)])));

const organizations = await rpc(accounts.admin.client, "get_my_organizations");
assert(Array.isArray(organizations) && organizations.length > 0, "School admin belongs to a local organization");
const organizationId = String(organizations[0].id);
for (const [role, account] of Object.entries(accounts)) {
  const roleOrganizations = await rpc(account.client, "get_my_organizations");
  assert(
    Array.isArray(roleOrganizations) && roleOrganizations.some((item) => String(item.id) === organizationId),
    `${role} belongs to the shared test organization`,
  );
}

const courseOptions = await rpc(accounts.admin.client, "list_organization_course_options", {
  p_organization_id: organizationId,
});
assert(Array.isArray(courseOptions) && courseOptions.length > 0, "At least one published course is available");
const selectedOption = courseOptions.find((course) => course.enabled) ?? courseOptions[0];
if (!selectedOption.enabled) {
  await rpc(accounts.admin.client, "set_organization_training_course_enabled", {
    p_organization_id: organizationId,
    p_course_id: selectedOption.id,
    p_enabled: true,
  });
}

const courses = await rpc(accounts.admin.client, "list_organization_course_catalog", {
  p_organization_id: organizationId,
});
const course = courses.find((item) => String(item.id) === String(selectedOption.id));
assert(course?.modules?.length, "The enabled course exposes schedulable modules");
const courseModule = course.modules[0];

const students = await rpc(accounts.admin.client, "list_organization_students", {
  p_organization_id: organizationId,
});
const student = students.find((item) => String(item.student_user_id) === accounts.student.session.user.id);
assert(student, "student@admin has an active organization person identity");
const studentPersonId = String(student.person_id ?? student.saved_person_id ?? student.student_user_id);

const instructors = await rpc(accounts.admin.client, "list_training_record_instructors", {
  p_organization_id: organizationId,
});
const instructor = instructors.find((item) => String(item.user_id) === accounts.instructor.session.user.id);
assert(instructor, "fi@admin is an organization instructor");

const existingEnrollments = await rpc(accounts.admin.client, "list_training_course_enrollments", {
  p_organization_id: organizationId,
});
const existingEnrollment = existingEnrollments.find((item) =>
  String(item.course_id) === String(course.id)
  && String(item.student_user_id) === accounts.student.session.user.id,
);
const enrollmentId = await rpc(accounts.admin.client, "save_training_course_enrollment", {
  p_enrollment: {
    ...(existingEnrollment ? { id: existingEnrollment.id } : {}),
    organization_id: organizationId,
    course_id: course.id,
    student_person_id: studentPersonId,
    student_user_id: accounts.student.session.user.id,
    assigned_instructor_user_id: accounts.instructor.session.user.id,
    status: "enrolled",
  },
});
assert(enrollmentId, "School admin enrolls the student");

const dispatchEnrollments = await rpc(accounts.dispatch.client, "list_training_course_enrollments", {
  p_organization_id: organizationId,
});
assert(dispatchEnrollments.some((item) => String(item.id) === String(enrollmentId)), "Dispatch sees the new enrollment");

const start = new Date(Date.now() + 10 * 60 * 1000);
const end = new Date(start.getTime() + 60 * 60 * 1000);
const lessonId = await rpc(accounts.dispatch.client, "save_training_course_lesson", {
  p_lesson: {
    organization_id: organizationId,
    enrollment_id: enrollmentId,
    course_module_id: courseModule.id,
    instructor_user_id: accounts.instructor.session.user.id,
    start_at: start.toISOString(),
    end_at: end.toISOString(),
    status: "scheduled",
    notes: `Local five-role E2E ${start.toISOString()}`,
  },
});
assert(lessonId, "Dispatch schedules a lesson");

await expectDenied(accounts.dispatch.client, "set_organization_training_course_enabled", {
  p_organization_id: organizationId,
  p_course_id: course.id,
  p_enabled: true,
});
await expectDenied(accounts.student.client, "save_training_course_lesson", {
  p_lesson: {
    organization_id: organizationId,
    enrollment_id: enrollmentId,
    course_module_id: courseModule.id,
    instructor_user_id: accounts.instructor.session.user.id,
    start_at: start.toISOString(),
    end_at: end.toISOString(),
    status: "scheduled",
    notes: "This mutation must be denied",
  },
});

const studentEnrollments = await rpc(accounts.student.client, "list_training_course_enrollments", {
  p_organization_id: organizationId,
});
const customerEnrollments = await rpc(accounts.customer.client, "list_training_course_enrollments", {
  p_organization_id: organizationId,
});
assert(studentEnrollments.some((item) => String(item.id) === String(enrollmentId)), "Student sees their enrollment");
assert(!customerEnrollments.some((item) => String(item.id) === String(enrollmentId)), "Customer cannot see another student's enrollment");

const studentLessons = await rpc(accounts.student.client, "list_training_course_lessons", {
  p_organization_id: organizationId,
});
const instructorLessons = await rpc(accounts.instructor.client, "list_training_course_lessons", {
  p_organization_id: organizationId,
});
const customerLessons = await rpc(accounts.customer.client, "list_training_course_lessons", {
  p_organization_id: organizationId,
});
assert(studentLessons.some((item) => String(item.id) === String(lessonId)), "Student sees the dispatched lesson");
assert(instructorLessons.some((item) => String(item.id) === String(lessonId)), "Instructor sees the assigned lesson");
assert(!customerLessons.some((item) => String(item.id) === String(lessonId)), "Customer cannot see another student's lesson");

const scores = (courseModule.line_items ?? []).map((item) => ({
  line_item_id: item.id,
  position: item.position,
  text: item.text,
  minimum_score: item.minimum_score,
  score: 5,
  note: "Completed in local role E2E",
}));
assert(scores.length > 0, "The selected course module has scoreable items");
const recordId = await rpc(accounts.instructor.client, "save_my_training_record", {
  p_record: {
    organization_id: organizationId,
    instructor_user_id: accounts.instructor.session.user.id,
    student_person_id: studentPersonId,
    course_id: course.id,
    course_module_id: courseModule.id,
    lesson_date: start.toISOString().slice(0, 10),
    aircraft_type: "Local Test Trainer",
    aircraft_tail_number: "N000PS",
    category_sel: 1,
    category_mel: 0,
    time_dual: 1,
    time_pic: 0,
    time_solo: 0,
    condition_day: 1,
    condition_night: 0,
    condition_xc: 0,
    condition_actual: 0,
    condition_simulated: 0,
    approaches: 0,
    landings_day: 1,
    landings_night: 0,
    route_from: "LOCAL",
    route_to: "LOCAL",
    flight_duration: 1,
    remarks: "Completed through fi@admin during local five-role E2E.",
    scores,
    final_status: "completed",
  },
});
assert(recordId, "Instructor completes the training record");

const completedLessons = await rpc(accounts.student.client, "list_training_course_lessons", {
  p_organization_id: organizationId,
});
const completedLesson = completedLessons.find((item) => String(item.id) === String(lessonId));
assert.equal(completedLesson?.status, "completed", "Training record completion synchronizes to the lesson");
assert.equal(String(completedLesson?.training_record_id), String(recordId), "Lesson links to the instructor record");

const studentRecords = await rpc(accounts.student.client, "list_organization_training_records", {
  p_organization_id: organizationId,
});
const customerRecords = await rpc(accounts.customer.client, "list_organization_training_records", {
  p_organization_id: organizationId,
});
assert(studentRecords.some((item) => String(item.id) === String(recordId)), "Student sees the completed record");
assert(!customerRecords.some((item) => String(item.id) === String(recordId)), "Customer cannot see another student's record");

const { chromium } = await import(playwrightPath);
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const storageKey = `sb-${new URL(localEnv.API_URL).hostname.split(".")[0]}-auth-token`;

async function contextFor(session) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route("**/*", (route) => isLocal(route.request().url()) ? route.continue() : route.abort());
  await context.addInitScript(({ key, value }) => localStorage.setItem(key, value), {
    key: storageKey,
    value: JSON.stringify(session),
  });
  return context;
}

async function openCourses(account, organizationView) {
  const context = await contextFor(account.session);
  const page = await context.newPage();
  await page.goto(`${appUrl}/console/${organizationView ? "organization" : "personal"}/courses`, {
    waitUntil: "domcontentloaded",
  });
  await page.locator(".dashboard-content").waitFor();
  await page.getByText("Loading…", { exact: true }).waitFor({ state: "hidden" }).catch(() => {});
  return { context, page };
}

try {
  const adminUi = await openCourses(accounts.admin, true);
  await adminUi.page.getByRole("button", { name: "Enroll student", exact: true }).click();
  await adminUi.page.getByRole("dialog", { name: "Enroll student", exact: true }).waitFor();
  await adminUi.page.keyboard.press("Escape");
  await adminUi.page.getByRole("dialog", { name: "Enroll student", exact: true }).waitFor({ state: "hidden" });
  await adminUi.page.getByRole("tab", { name: /catalog/i }).click();
  assert(await adminUi.page.getByRole("button", { name: /^(Enable|Disable)$/ }).first().isVisible(), "Admin can manage the catalog");
  await adminUi.context.close();

  const dispatchUi = await openCourses(accounts.dispatch, true);
  await dispatchUi.page.getByRole("tab", { name: /schedule/i }).click();
  await dispatchUi.page.getByRole("button", { name: "Schedule lesson", exact: true }).click();
  await dispatchUi.page.getByRole("dialog", { name: "Schedule lesson", exact: true }).waitFor();
  await dispatchUi.page.keyboard.press("Escape");
  await dispatchUi.page.getByRole("tab", { name: /catalog/i }).click();
  assert.equal(await dispatchUi.page.getByRole("button", { name: /^(Enable|Disable)$/ }).count(), 0, "Dispatch cannot manage the catalog");
  await dispatchUi.context.close();

  const instructorUi = await openCourses(accounts.instructor, true);
  assert.equal(await instructorUi.page.getByRole("button", { name: "Enroll student", exact: true }).count(), 0, "Instructor cannot enroll students");
  await instructorUi.page.getByRole("tab", { name: /schedule/i }).click();
  assert(await instructorUi.page.getByText("completed", { exact: true }).first().isVisible(), "Instructor sees the completed lesson state");
  await instructorUi.context.close();

  const studentUi = await openCourses(accounts.student, false);
  assert.equal(await studentUi.page.getByRole("button", { name: "Enroll student", exact: true }).count(), 0, "Student has no enrollment mutation");
  await studentUi.page.getByRole("tab", { name: /schedule/i }).click();
  assert(await studentUi.page.getByText("completed", { exact: true }).first().isVisible(), "Student receives the completed lesson state");
  await studentUi.context.close();

  const customerUi = await openCourses(accounts.customer, false);
  assert(await customerUi.page.getByText("No course enrollments", { exact: true }).isVisible(), "Customer sees no other student's enrollment");
  assert.equal(await customerUi.page.getByRole("button", { name: "Schedule lesson", exact: true }).count(), 0, "Customer has no schedule mutation");
  await customerUi.context.close();
} finally {
  await browser.close();
}

console.log("Course five-role local E2E passed: enrollment, dispatch, lesson completion, synchronization, and isolation.");
