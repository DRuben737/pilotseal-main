import { AdminPageHeader } from "@/components/admin/AdminConsole";
import OrganizationRolePermissions from "@/components/dashboard/OrganizationRolePermissions";

export const metadata = { title: "Roles & Permissions" };

export default function Page() {
  return (
    <section className="grid gap-4 pb-6">
      <AdminPageHeader
        eyebrow="Organization"
        title="Roles & permissions"
        action={<OrganizationRolePermissions />}
      />
    </section>
  );
}
