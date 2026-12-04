import { Suspense } from "react";

import OrganizationManager from "@/components/dashboard/OrganizationManager";
import OrganizationRolePermissions from "@/components/dashboard/OrganizationRolePermissions";

export const metadata = { title: "Team Management" };

export default function Page() {
  return <Suspense fallback={null}><OrganizationManager view="people" peopleActions={<OrganizationRolePermissions />} /></Suspense>;
}
