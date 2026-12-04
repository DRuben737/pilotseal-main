import { Suspense } from "react";

import OrganizationManager from "@/components/dashboard/OrganizationManager";

export const metadata = { title: "Organization Aircraft" };

export default function Page() {
  return <Suspense fallback={null}><OrganizationManager view="fleet" /></Suspense>;
}
