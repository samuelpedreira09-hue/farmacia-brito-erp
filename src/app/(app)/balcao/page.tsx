import { ShoppingCart } from "lucide-react";
import { PlaceholderPage } from "@/components/shell/placeholder-page";

export default function BalcaoPage() {
  return (
    <PlaceholderPage
      title="Vendas / Balcão"
      description="Atendimento rápido de balcão com leitor USB, baixa automática FEFO e bloqueio de vencidos."
      icon={ShoppingCart}
    />
  );
}
