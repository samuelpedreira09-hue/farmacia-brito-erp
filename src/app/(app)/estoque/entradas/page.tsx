import { Suspense } from "react";
import { EntriesView } from "@/components/entries/entries-view";

export default function EntradasPage() {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-7xl animate-pulse rounded-xl bg-muted" role="status" aria-label="Carregando entradas" />}>
      <EntriesView />
    </Suspense>
  );
}
