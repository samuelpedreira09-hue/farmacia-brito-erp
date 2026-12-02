import { AdminGuard } from "@/components/admin/admin-guard";
import { SngpcView } from "@/components/admin/sngpc-view";

export default function SngpcPage() {
  return (
    <AdminGuard>
      <SngpcView />
    </AdminGuard>
  );
}
