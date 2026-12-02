import { AdminGuard } from "@/components/admin/admin-guard";
import { UsersView } from "@/components/admin/users-view";

export default function UsuariosPage() {
  return (
    <AdminGuard>
      <UsersView />
    </AdminGuard>
  );
}
