import { getSupabaseClient } from "@/lib/supabase";

export type CourseEnrollmentStatus = "enrolled" | "active" | "completed" | "withdrawn";
export type CourseLessonStatus = "scheduled" | "completed" | "cancelled";

export type CourseCatalogOption = {
  id: string;
  stable_key: string;
  provider_name: string;
  title: string;
  revision_label: string;
  module_count: number;
  enabled: boolean;
};

export type CourseLesson = {
  id: string;
  organization_id: string;
  enrollment_id: string;
  course_module_id: string;
  course_title: string;
  module_label: string;
  student_name: string;
  instructor_user_id: string;
  instructor_name: string;
  training_record_id: string | null;
  start_at: string;
  end_at: string;
  status: CourseLessonStatus;
  notes: string;
  updated_at: string;
};

export type CourseEnrollment = {
  id: string;
  organization_id: string;
  course_id: string;
  course_title: string;
  student_person_id: string;
  student_user_id: string | null;
  student_name: string;
  assigned_instructor_user_id: string | null;
  instructor_name: string;
  status: CourseEnrollmentStatus;
  completed_module_count: number;
  total_module_count: number;
  enrolled_at: string;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
};

const status = (value: unknown): CourseEnrollmentStatus =>
  value === "active" || value === "completed" || value === "withdrawn" ? value : "enrolled";

export async function fetchCourseEnrollments(organizationId: string) {
  const { data, error } = await getSupabaseClient().rpc("list_training_course_enrollments", {
    p_organization_id: organizationId,
  });
  if (error) throw error;
  return (Array.isArray(data) ? data : []).map((value) => {
    const row = value as Record<string, unknown>;
    return {
      id: String(row.id ?? ""),
      organization_id: String(row.organization_id ?? ""),
      course_id: String(row.course_id ?? ""),
      course_title: String(row.course_title ?? "Course"),
      student_person_id: String(row.student_person_id ?? ""),
      student_user_id: typeof row.student_user_id === "string" ? row.student_user_id : null,
      student_name: String(row.student_name ?? "Student"),
      assigned_instructor_user_id: typeof row.assigned_instructor_user_id === "string" ? row.assigned_instructor_user_id : null,
      instructor_name: String(row.instructor_name ?? "Unassigned"),
      status: status(row.status),
      completed_module_count: Number(row.completed_module_count ?? 0),
      total_module_count: Number(row.total_module_count ?? 0),
      enrolled_at: String(row.enrolled_at ?? ""),
      started_at: typeof row.started_at === "string" ? row.started_at : null,
      completed_at: typeof row.completed_at === "string" ? row.completed_at : null,
      updated_at: String(row.updated_at ?? ""),
    } satisfies CourseEnrollment;
  });
}

export async function saveCourseEnrollment(input: {
  id?: string;
  organization_id: string;
  course_id: string;
  student_person_id: string;
  student_user_id: string | null;
  assigned_instructor_user_id: string | null;
  status: CourseEnrollmentStatus;
}) {
  const { data, error } = await getSupabaseClient().rpc("save_training_course_enrollment", {
    p_enrollment: input,
  });
  if (error) throw error;
  return String(data ?? "");
}

export async function fetchCourseCatalogOptions(organizationId: string) {
  const { data, error } = await getSupabaseClient().rpc("list_organization_course_options", {
    p_organization_id: organizationId,
  });
  if (error) throw error;
  return (Array.isArray(data) ? data : []).map((value) => {
    const row = value as Record<string, unknown>;
    return {
      id: String(row.id ?? ""),
      stable_key: String(row.stable_key ?? ""),
      provider_name: String(row.provider_name ?? ""),
      title: String(row.title ?? "Course"),
      revision_label: String(row.revision_label ?? ""),
      module_count: Number(row.module_count ?? 0),
      enabled: row.enabled === true,
    } satisfies CourseCatalogOption;
  });
}

export async function setOrganizationCourseEnabled(organizationId: string, courseId: string, enabled: boolean) {
  const { error } = await getSupabaseClient().rpc("set_organization_training_course_enabled", {
    p_organization_id: organizationId,
    p_course_id: courseId,
    p_enabled: enabled,
  });
  if (error) throw error;
}

export async function fetchCourseLessons(organizationId: string) {
  const { data, error } = await getSupabaseClient().rpc("list_training_course_lessons", {
    p_organization_id: organizationId,
  });
  if (error) throw error;
  return (Array.isArray(data) ? data : []).map((value) => {
    const row = value as Record<string, unknown>;
    const lessonStatus: CourseLessonStatus = row.status === "completed" || row.status === "cancelled" ? row.status : "scheduled";
    return {
      id: String(row.id ?? ""),
      organization_id: String(row.organization_id ?? ""),
      enrollment_id: String(row.enrollment_id ?? ""),
      course_module_id: String(row.course_module_id ?? ""),
      course_title: String(row.course_title ?? "Course"),
      module_label: String(row.module_label ?? "Module"),
      student_name: String(row.student_name ?? "Student"),
      instructor_user_id: String(row.instructor_user_id ?? ""),
      instructor_name: String(row.instructor_name ?? "Instructor"),
      training_record_id: typeof row.training_record_id === "string" ? row.training_record_id : null,
      start_at: String(row.start_at ?? ""),
      end_at: String(row.end_at ?? ""),
      status: lessonStatus,
      notes: String(row.notes ?? ""),
      updated_at: String(row.updated_at ?? ""),
    } satisfies CourseLesson;
  });
}

export async function saveCourseLesson(input: {
  id?: string;
  organization_id: string;
  enrollment_id: string;
  course_module_id: string;
  instructor_user_id: string;
  start_at: string;
  end_at: string;
  status: "scheduled" | "cancelled";
  notes: string;
}) {
  const { data, error } = await getSupabaseClient().rpc("save_training_course_lesson", { p_lesson: input });
  if (error) throw error;
  return String(data ?? "");
}
