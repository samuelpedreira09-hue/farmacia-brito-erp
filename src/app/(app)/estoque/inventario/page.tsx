import { ClipboardCheck } from "lucide-react";
import { PlaceholderPage } from "@/components/shell/placeholder-page";

export default function InventarioPage() {
  return (
    <PlaceholderPage
      title="Inventário"
      description="Contagem física por lote, conferência com leitor de código de barras e ajustes."
      icon={ClipboardCheck}
    />
  );
}
