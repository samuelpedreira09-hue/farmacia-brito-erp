import { Suspense } from "react";
import { ProductsView } from "@/components/products/products-view";

export default function ProdutosPage() {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-7xl animate-pulse rounded-xl bg-muted" role="status" aria-label="Carregando produtos" />}>
      <ProductsView />
    </Suspense>
  );
}
