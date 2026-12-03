import { Suspense } from "react";
import { ControlledView } from "@/components/controlled/controlled-view";

export default function ControladosPage() {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-6xl animate-pulse rounded-xl bg-muted" role="status" aria-label="Carregando controlados" />}>
      <ControlledView />
    </Suspense>
  );
}
