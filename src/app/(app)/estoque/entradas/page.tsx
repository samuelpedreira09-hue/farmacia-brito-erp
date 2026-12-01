import { PackagePlus } from "lucide-react";
import { PlaceholderPage } from "@/components/shell/placeholder-page";

export default function EntradasPage() {
  return (
    <PlaceholderPage
      title="Entradas"
      description="Recebimento de mercadorias, conferência de NF-e XML e registro de lotes."
      icon={PackagePlus}
    />
  );
}
