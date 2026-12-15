import CourseOperationsManager from "@/components/dashboard/CourseOperationsManager";

export const metadata = { title: "Organization Courses" };

export default function Page() {
  return <CourseOperationsManager organizationView />;
}
