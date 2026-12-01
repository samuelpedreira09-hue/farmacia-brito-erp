import { Settings } from "lucide-react";
import { PlaceholderPage } from "@/components/shell/placeholder-page";

export default function ConfiguracoesPage() {
  return (
    <PlaceholderPage
      title="Configurações"
      description="Limiares de validade, dados da farmácia, perfis de acesso e permissões."
      icon={Settings}
    />
  );
}
