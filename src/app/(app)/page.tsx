import { LayoutDashboard } from "lucide-react";
import { PlaceholderPage } from "@/components/shell/placeholder-page";

export default function HomePage() {
  return (
    <PlaceholderPage
      title="Visão geral"
      description="Indicadores de estoque, validade por semana e ações prioritárias do dia."
      icon={LayoutDashboard}
      phaseLabel="Shell F1 pronto · Dashboard na F2"
    />
  );
}
