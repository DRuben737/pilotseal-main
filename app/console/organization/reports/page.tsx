import { Suspense } from "react";

import ReportsManager from "@/components/dashboard/ReportsManager";

export const metadata = { title: "Organization Reports" };

export default function Page() {
  return <Suspense fallback={null}><ReportsManager /></Suspense>;
}
