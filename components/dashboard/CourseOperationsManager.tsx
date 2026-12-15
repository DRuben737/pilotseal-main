"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { CompactButton, DetailDrawer, EmptyState, StatusBadge } from "@/components/admin/AdminConsole";
import { useOrganization } from "@/components/organizations/OrganizationProvider";
import {
  fetchCourseCatalogOptions,
  fetchCourseEnrollments,
  fetchCourseLessons,
  saveCourseEnrollment,
  saveCourseLesson,
  setOrganizationCourseEnabled,
  type CourseCatalogOption,
  type CourseEnrollment,
  type CourseEnrollmentStatus,
  type CourseLesson,
} from "@/lib/course-enrollments";
import { fetchOrganizationStudents, hasOrganizationPermission, type OrganizationStudent } from "@/lib/organizations";
import { fetchOrganizationCourseCatalog, type TrainingCourse } from "@/lib/training-guide";
import { fetchTrainingRecordInstructors, type TrainingRecordInstructor } from "@/lib/training-records";

const statusTone: Record<CourseEnrollmentStatus, "neutral" | "info" | "success" | "warning"> = {
  enrolled: "neutral",
  active: "info",
  completed: "success",
  withdrawn: "warning",
};

type EnrollmentDraft = {
  studentId: string;
  courseId: string;
  instructorId: string;
};

type LessonDraft = {
  enrollmentId: string;
  moduleId: string;
  instructorId: string;
  startAt: string;
  endAt: string;
  notes: string;
};

const emptyEnrollmentDraft = (): EnrollmentDraft => ({ studentId: "", courseId: "", instructorId: "" });
const emptyLessonDraft = (): LessonDraft => ({ enrollmentId: "", moduleId: "", instructorId: "", startAt: "", endAt: "", notes: "" });

function studentId(student: OrganizationStudent) {
  return student.person_id || student.saved_person_id || student.student_user_id;
}

export default function CourseOperationsManager({ organizationView = false }: { organizationView?: boolean }) {
  const { activeOrganization } = useOrganization();
  const canViewEnrollments = hasOrganizationPermission(activeOrganization, "course_enrollment_view");
  const canViewCatalog = hasOrganizationPermission(activeOrganization, "course_catalog_view");
  const canViewSchedule = hasOrganizationPermission(activeOrganization, "course_schedule_view");
  const canViewTrainingRecords = hasOrganizationPermission(activeOrganization, "training_records_view");
  const canManageEnrollments = organizationView && hasOrganizationPermission(activeOrganization, "course_enrollment_manage");
  const canManageCatalog = organizationView && hasOrganizationPermission(activeOrganization, "course_catalog_manage");
  const canManageSchedule = organizationView && hasOrganizationPermission(activeOrganization, "course_schedule_manage");
  const [enrollments, setEnrollments] = useState<CourseEnrollment[]>([]);
  const [courses, setCourses] = useState<TrainingCourse[]>([]);
  const [catalog, setCatalog] = useState<CourseCatalogOption[]>([]);
  const [lessons, setLessons] = useState<CourseLesson[]>([]);
  const [students, setStudents] = useState<OrganizationStudent[]>([]);
  const [instructors, setInstructors] = useState<TrainingRecordInstructor[]>([]);
  const [view, setView] = useState<"enrollments" | "schedule" | "catalog">("enrollments");
  const [editorOpen, setEditorOpen] = useState(false);
  const [lessonEditorOpen, setLessonEditorOpen] = useState(false);
  const [draft, setDraft] = useState<EnrollmentDraft>(emptyEnrollmentDraft);
  const [lessonDraft, setLessonDraft] = useState<LessonDraft>(emptyLessonDraft);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function reload() {
    if (!activeOrganization?.id || (!canViewEnrollments && !canViewCatalog && !canViewSchedule)) return;
    setLoading(true);
    setMessage("");
    try {
      const [nextEnrollments, nextCourses, nextCatalog, nextLessons, nextStudents, nextInstructors] = await Promise.all([
        canViewEnrollments || canManageSchedule ? fetchCourseEnrollments(activeOrganization.id) : Promise.resolve([]),
        canManageEnrollments || canManageSchedule ? fetchOrganizationCourseCatalog(activeOrganization.id) : Promise.resolve([]),
        canViewCatalog ? fetchCourseCatalogOptions(activeOrganization.id) : Promise.resolve([]),
        canViewSchedule ? fetchCourseLessons(activeOrganization.id) : Promise.resolve([]),
        canManageEnrollments ? fetchOrganizationStudents(activeOrganization.id) : Promise.resolve([]),
        canManageEnrollments || canManageSchedule ? fetchTrainingRecordInstructors(activeOrganization.id) : Promise.resolve([]),
      ]);
      setEnrollments(nextEnrollments);
      setCourses(nextCourses);
      setCatalog(nextCatalog);
      setLessons(nextLessons);
      setStudents(nextStudents);
      setInstructors(nextInstructors);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to load courses.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOrganization?.id, canManageEnrollments, canManageSchedule, canViewCatalog, canViewEnrollments, canViewSchedule]);

  useEffect(() => {
    const allowed = { enrollments: canViewEnrollments, schedule: canViewSchedule, catalog: canViewCatalog };
    if (!allowed[view]) setView(canViewEnrollments ? "enrollments" : canViewSchedule ? "schedule" : "catalog");
  }, [canViewCatalog, canViewEnrollments, canViewSchedule, view]);

  if (!activeOrganization) return <EmptyState title="Select an organization" />;
  if (!canViewEnrollments && !canViewCatalog && !canViewSchedule) return <EmptyState title="Course access is not assigned" />;

  async function createEnrollment() {
    const student = students.find((item) => studentId(item) === draft.studentId);
    if (!activeOrganization || !student || !draft.courseId) return;
    setBusy(true);
    setMessage("");
    try {
      await saveCourseEnrollment({
        organization_id: activeOrganization.id,
        course_id: draft.courseId,
        student_person_id: draft.studentId,
        student_user_id: student.student_user_id,
        assigned_instructor_user_id: draft.instructorId || null,
        status: "enrolled",
      });
      await reload();
      setDraft(emptyEnrollmentDraft());
      setEditorOpen(false);
      setMessage("Student enrolled.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to enroll student.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleCourse(course: CourseCatalogOption) {
    if (!activeOrganization) return;
    setBusy(true);
    setMessage("");
    try {
      await setOrganizationCourseEnabled(activeOrganization.id, course.id, !course.enabled);
      await reload();
      setMessage(course.enabled ? "Course disabled." : "Course enabled.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to update course.");
    } finally {
      setBusy(false);
    }
  }

  function selectLessonEnrollment(enrollmentId: string) {
    const enrollment = enrollments.find((item) => item.id === enrollmentId);
    const course = courses.find((item) => item.id === enrollment?.course_id);
    setLessonDraft((current) => ({
      ...current,
      enrollmentId,
      moduleId: course?.modules[0]?.id ?? "",
      instructorId: enrollment?.assigned_instructor_user_id ?? "",
    }));
  }

  async function createLesson() {
    if (!activeOrganization || !lessonDraft.enrollmentId || !lessonDraft.moduleId || !lessonDraft.instructorId) return;
    setBusy(true);
    setMessage("");
    try {
      await saveCourseLesson({
        organization_id: activeOrganization.id,
        enrollment_id: lessonDraft.enrollmentId,
        course_module_id: lessonDraft.moduleId,
        instructor_user_id: lessonDraft.instructorId,
        start_at: new Date(lessonDraft.startAt).toISOString(),
        end_at: new Date(lessonDraft.endAt).toISOString(),
        status: "scheduled",
        notes: lessonDraft.notes,
      });
      await reload();
      setLessonDraft(emptyLessonDraft());
      setLessonEditorOpen(false);
      setMessage("Lesson scheduled.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to schedule lesson.");
    } finally {
      setBusy(false);
    }
  }

  async function cancelLesson(lesson: CourseLesson) {
    setBusy(true);
    setMessage("");
    try {
      await saveCourseLesson({
        id: lesson.id,
        organization_id: lesson.organization_id,
        enrollment_id: lesson.enrollment_id,
        course_module_id: lesson.course_module_id,
        instructor_user_id: lesson.instructor_user_id,
        start_at: lesson.start_at,
        end_at: lesson.end_at,
        status: "cancelled",
        notes: lesson.notes,
      });
      await reload();
      setMessage("Lesson cancelled.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to cancel lesson.");
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(enrollment: CourseEnrollment, next: CourseEnrollmentStatus) {
    setBusy(true);
    setMessage("");
    try {
      await saveCourseEnrollment({
        id: enrollment.id,
        organization_id: enrollment.organization_id,
        course_id: enrollment.course_id,
        student_person_id: enrollment.student_person_id,
        student_user_id: enrollment.student_user_id,
        assigned_instructor_user_id: enrollment.assigned_instructor_user_id,
        status: next,
      });
      await reload();
      setMessage("Enrollment updated.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to update enrollment.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="grid gap-4 pb-6">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
      <div className="inline-flex rounded-xl bg-slate-100 p-1 [corner-shape:squircle]" role="tablist" aria-label="Course views">
        {(["enrollments", "schedule", "catalog"] as const).filter((item) => item === "enrollments" ? canViewEnrollments : item === "schedule" ? canViewSchedule : canViewCatalog).map((item) => <button key={item} type="button" role="tab" aria-selected={view === item} className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition-colors [corner-shape:squircle] ${view === item ? "bg-white text-slate-950 shadow-sm" : "text-slate-600 hover:text-slate-950"}`} onClick={() => setView(item)}>{item}</button>)}
      </div>
      {canManageEnrollments && view === "enrollments" ? <CompactButton type="button" tone="primary" onClick={() => setEditorOpen(true)}>Enroll student</CompactButton> : null}
      {canManageSchedule && view === "schedule" ? <CompactButton type="button" tone="primary" onClick={() => setLessonEditorOpen(true)}>Schedule lesson</CompactButton> : null}
    </div>

    {message ? <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700 [corner-shape:squircle]" role="status">{message}</p> : null}
    {loading ? <p className="py-10 text-center text-sm text-slate-500">Loading…</p> : null}

    {!loading && view === "enrollments" ? <div className="grid gap-2">
      {!enrollments.length ? <EmptyState title="No course enrollments" /> : enrollments.map((enrollment) => {
        const progress = enrollment.total_module_count > 0 ? Math.round(enrollment.completed_module_count / enrollment.total_module_count * 100) : 0;
        return <article key={enrollment.id} className="rounded-xl border border-slate-200 bg-white p-4 [corner-shape:squircle]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0"><h2 className="truncate text-sm font-semibold text-slate-950">{enrollment.course_title}</h2><p className="mt-1 text-xs text-slate-600">{enrollment.student_name} · {enrollment.instructor_name}</p></div>
            {canManageEnrollments ? <select aria-label={`${enrollment.student_name} enrollment status`} disabled={busy} value={enrollment.status} onChange={(event) => void changeStatus(enrollment, event.target.value as CourseEnrollmentStatus)} className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]"><option value="enrolled">Enrolled</option><option value="active">Active</option><option value="completed">Completed</option><option value="withdrawn">Withdrawn</option></select> : <StatusBadge tone={statusTone[enrollment.status]}>{enrollment.status}</StatusBadge>}
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600 transition-[width] duration-200" style={{ width: `${progress}%` }}/></div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500"><span className="tabular-nums">{enrollment.completed_module_count} / {enrollment.total_module_count} modules</span>{canViewTrainingRecords ? <Link className="font-semibold text-blue-700 hover:text-blue-800" href={`${organizationView ? "/console/organization" : "/console/personal"}/training-records`}>Training records</Link> : null}</div>
        </article>;
      })}
    </div> : null}

    {!loading && view === "schedule" ? <div className="grid gap-2">{!lessons.length ? <EmptyState title="No scheduled lessons" /> : lessons.map((lesson) => <article key={lesson.id} className="rounded-xl border border-slate-200 bg-white p-4 [corner-shape:squircle]"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-sm font-semibold text-slate-950">{lesson.course_title} · {lesson.module_label}</h2><p className="mt-1 text-xs text-slate-600">{lesson.student_name} · {lesson.instructor_name}</p><p className="mt-1 text-xs tabular-nums text-slate-500">{new Date(lesson.start_at).toLocaleString()} – {new Date(lesson.end_at).toLocaleTimeString()}</p></div><div className="flex items-center gap-2"><StatusBadge tone={lesson.status === "completed" ? "success" : lesson.status === "cancelled" ? "warning" : "info"}>{lesson.status}</StatusBadge>{canManageSchedule && lesson.status === "scheduled" ? <CompactButton type="button" disabled={busy} onClick={() => void cancelLesson(lesson)}>Cancel</CompactButton> : null}</div></div>{lesson.notes ? <p className="mt-3 text-sm text-slate-600">{lesson.notes}</p> : null}</article>)}</div> : null}

    {!loading && view === "catalog" ? <div className="grid gap-2">{!catalog.length ? <EmptyState title="No published courses" /> : catalog.map((course) => <article key={course.id} className="rounded-xl border border-slate-200 bg-white p-4 [corner-shape:squircle]"><div className="flex items-start justify-between gap-3"><div><h2 className="text-sm font-semibold text-slate-950">{course.title}</h2><p className="mt-1 text-xs text-slate-500">{course.provider_name} · {course.revision_label}</p></div><div className="flex items-center gap-2"><span className="tabular-nums text-xs font-semibold text-slate-600">{course.module_count} modules</span><StatusBadge tone={course.enabled ? "success" : "neutral"}>{course.enabled ? "enabled" : "disabled"}</StatusBadge>{canManageCatalog ? <CompactButton type="button" disabled={busy} onClick={() => void toggleCourse(course)}>{course.enabled ? "Disable" : "Enable"}</CompactButton> : null}</div></div></article>)}</div> : null}

    <DetailDrawer open={editorOpen} onClose={() => { if (!busy) { setEditorOpen(false); setDraft(emptyEnrollmentDraft()); } }} title="Enroll student">
      <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void createEnrollment(); }}>
        <label className="grid gap-1 text-xs font-semibold text-slate-700">Student<select required value={draft.studentId} onChange={(event) => setDraft((current) => ({ ...current, studentId: event.target.value }))} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]"><option value="">Select student</option>{students.map((student) => <option key={studentId(student)} value={studentId(student)}>{student.formal_name || student.account_nickname}</option>)}</select></label>
        <label className="grid gap-1 text-xs font-semibold text-slate-700">Course<select required value={draft.courseId} onChange={(event) => setDraft((current) => ({ ...current, courseId: event.target.value }))} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]"><option value="">Select course</option>{courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}</select></label>
        <label className="grid gap-1 text-xs font-semibold text-slate-700">Instructor<select value={draft.instructorId} onChange={(event) => setDraft((current) => ({ ...current, instructorId: event.target.value }))} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]"><option value="">Unassigned</option>{instructors.map((instructor) => <option key={instructor.user_id} value={instructor.user_id}>{instructor.display_name}</option>)}</select></label>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4"><CompactButton type="button" disabled={busy} onClick={() => setEditorOpen(false)}>Cancel</CompactButton><CompactButton type="submit" tone="primary" disabled={busy || !draft.studentId || !draft.courseId}>{busy ? "Saving…" : "Enroll"}</CompactButton></div>
      </form>
    </DetailDrawer>

    <DetailDrawer open={lessonEditorOpen} onClose={() => { if (!busy) { setLessonEditorOpen(false); setLessonDraft(emptyLessonDraft()); } }} title="Schedule lesson">
      <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void createLesson(); }}>
        <label className="grid gap-1 text-xs font-semibold text-slate-700">Enrollment<select required value={lessonDraft.enrollmentId} onChange={(event) => selectLessonEnrollment(event.target.value)} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]"><option value="">Select enrollment</option>{enrollments.filter((item) => item.status !== "withdrawn" && item.status !== "completed").map((item) => <option key={item.id} value={item.id}>{item.student_name} · {item.course_title}</option>)}</select></label>
        <label className="grid gap-1 text-xs font-semibold text-slate-700">Module<select required value={lessonDraft.moduleId} onChange={(event) => setLessonDraft((current) => ({ ...current, moduleId: event.target.value }))} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]"><option value="">Select module</option>{courses.find((course) => course.id === enrollments.find((item) => item.id === lessonDraft.enrollmentId)?.course_id)?.modules.map((module) => <option key={module.id} value={module.id}>Stage {module.stage_number} · Module {module.module_number} · {module.module_type}</option>)}</select></label>
        <label className="grid gap-1 text-xs font-semibold text-slate-700">Instructor<select required value={lessonDraft.instructorId} onChange={(event) => setLessonDraft((current) => ({ ...current, instructorId: event.target.value }))} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]"><option value="">Select instructor</option>{instructors.map((instructor) => <option key={instructor.user_id} value={instructor.user_id}>{instructor.display_name}</option>)}</select></label>
        <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-xs font-semibold text-slate-700">Start<input required type="datetime-local" value={lessonDraft.startAt} onChange={(event) => setLessonDraft((current) => ({ ...current, startAt: event.target.value }))} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]" /></label><label className="grid gap-1 text-xs font-semibold text-slate-700">End<input required type="datetime-local" value={lessonDraft.endAt} onChange={(event) => setLessonDraft((current) => ({ ...current, endAt: event.target.value }))} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal text-slate-950 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]" /></label></div>
        <label className="grid gap-1 text-xs font-semibold text-slate-700">Notes<textarea value={lessonDraft.notes} maxLength={1000} onChange={(event) => setLessonDraft((current) => ({ ...current, notes: event.target.value }))} className="min-h-24 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-950 focus:outline-none focus:shadow-[0_0_0_2px_white,0_0_0_5px_rgb(37_99_235_/_0.35)] [corner-shape:squircle]" /></label>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4"><CompactButton type="button" disabled={busy} onClick={() => { setLessonEditorOpen(false); setLessonDraft(emptyLessonDraft()); }}>Cancel</CompactButton><CompactButton type="submit" tone="primary" disabled={busy || !lessonDraft.enrollmentId || !lessonDraft.moduleId || !lessonDraft.instructorId || !lessonDraft.startAt || !lessonDraft.endAt}>{busy ? "Saving…" : "Schedule"}</CompactButton></div>
      </form>
    </DetailDrawer>
  </div>;
}
