import type { ProductSearchHit, ProductStock } from "@/lib/contracts";
import { normalizeSearch } from "../normalize-search";

export type SearchProduct = Pick<ProductSearchHit, "id" | "ean" | "name" | "active_ingredient" | "presentation" | "classification" | "sale_price"> & { active: boolean };

export function rankProducts(products: readonly SearchProduct[], q: string, limit: number) {
  const term = normalizeSearch(q).trim();
  if (!term) return [];
  const matches = [];
  for (const product of products) {
    if (!product.active) continue;
    const name = normalizeSearch(product.name);
    const ingredient = normalizeSearch(product.active_ingredient ?? "");
    let rank: number;
    if (product.ean === q) rank = 0;
    else if (name.startsWith(term) || ingredient.startsWith(term)) rank = 1;
    else if (name.includes(term) || ingredient.includes(term)) rank = 2;
    else continue;
    matches.push({ product, name, rank });
  }

  matches.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, "pt-BR") ||
    a.product.id.localeCompare(b.product.id));
  return matches.slice(0, limit).map(({ product }) => product);
}

export function toSearchHits(
  products: readonly SearchProduct[],
  stock: readonly Pick<ProductStock, "product_id" | "sellable_balance">[],
): ProductSearchHit[] {
  const balances = new Map(stock.map((row) => [row.product_id, row.sellable_balance]));
  return products.map(({ id, ean, name, active_ingredient, presentation, classification, sale_price }) => ({
    id, ean, name, active_ingredient, presentation, classification, sale_price,
    sellable_balance: balances.get(id) ?? 0,
  }));
}
