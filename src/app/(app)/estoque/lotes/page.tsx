import { CalendarClock } from "lucide-react";
import { PlaceholderPage } from "@/components/shell/placeholder-page";

export default function LotesPage() {
  return (
    <PlaceholderPage
      title="Lotes & Validade"
      description="Controle de saldos por lote, faixas de validade e ordem FEFO."
      icon={CalendarClock}
    />
  );
}
