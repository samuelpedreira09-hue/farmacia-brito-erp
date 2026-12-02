import { AdminGuard } from "@/components/admin/admin-guard";
import { AuditView } from "@/components/admin/audit-view";

export default function AuditoriaPage() {
  return (
    <AdminGuard>
      <AuditView />
    </AdminGuard>
  );
}
