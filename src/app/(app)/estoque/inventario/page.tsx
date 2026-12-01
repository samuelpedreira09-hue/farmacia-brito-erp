import { Suspense } from "react";
import { InventoryView } from "@/components/inventory/inventory-view";

export default function InventarioPage() {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-6xl animate-pulse rounded-xl bg-muted" aria-label="Carregando inventário" />}>
      <InventoryView />
    </Suspense>
  );
}
