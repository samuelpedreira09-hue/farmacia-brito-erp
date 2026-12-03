import { Suspense } from "react";
import { ReportsView } from "@/components/reports/reports-view";

export default function RelatoriosPage() {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-7xl animate-pulse rounded-xl bg-muted" role="status" aria-label="Carregando relatórios" />}>
      <ReportsView />
    </Suspense>
  );
}
