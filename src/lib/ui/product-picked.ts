import type { ProductSearchHit } from "@/lib/contracts";

/** Evento da paleta (Ctrl+K/F2) ao escolher um produto. Quem trata chama preventDefault(). */
export const PRODUCT_PICKED_EVENT = "fb:product-picked";

/** Dispara o evento; retorna true se NINGUÉM consumiu (a paleta segue o comportamento padrão). */
export function dispatchProductPicked(hit: ProductSearchHit): boolean {
  if (typeof window === "undefined") return true;
  return window.dispatchEvent(new CustomEvent<ProductSearchHit>(PRODUCT_PICKED_EVENT, { detail: hit, cancelable: true }));
}

export function onProductPicked(handler: (hit: ProductSearchHit) => void): () => void {
  const listener = (event: Event) => {
    event.preventDefault();
    handler((event as CustomEvent<ProductSearchHit>).detail);
  };
  window.addEventListener(PRODUCT_PICKED_EVENT, listener);
  return () => window.removeEventListener(PRODUCT_PICKED_EVENT, listener);
}
