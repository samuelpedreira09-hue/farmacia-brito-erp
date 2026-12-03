import { Suspense } from "react";
import { LotsView } from "@/components/stock/lots-view";

export default function LotesPage() {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-7xl animate-pulse rounded-xl bg-muted" role="status" aria-label="Carregando lotes" />}>
      <LotsView />
    </Suspense>
  );
}
