import { RoleGuard } from "@/components/auth/role-guard";
import { AdminShell } from "@/components/layout/admin-shell";
import { AdminCorrectionsView } from "@/features/admin/admin-corrections-view";

export default function AdminCorrectionsPage() {
  return (
    <RoleGuard allowedRoles={["ADMIN"]}>
      <AdminShell>
        <AdminCorrectionsView />
      </AdminShell>
    </RoleGuard>
  );
}
