"use server";

import { getByEanInput, searchProductsInput, type GetByEanOutput } from "@/lib/contracts";
import { toSearchHits } from "../catalog/search";
import { searchCatalogProducts } from "../catalog/repository";
import { ActionError, required, runAction, unwrap } from "./run-action";

export async function searchProducts(input: unknown) {
  return runAction(searchProductsInput, input, async (db, data) => {
    if (data.limit < 0) throw new ActionError("VALIDATION", "O limite deve ser maior ou igual a zero.");
    if (data.limit === 0) return [];

    const matches = await searchCatalogProducts(db, data.q, data.limit);
    if (matches.length === 0) return [];

    const stock = required(await unwrap(db.from("product_stock")
      .select("product_id,sellable_balance").in("product_id", matches.map((product) => product.id))));
    return toSearchHits(matches, stock);
  });
}

export async function getByEan(input: unknown) {
  return runAction(getByEanInput, input, async (db, data): Promise<GetByEanOutput> => {
    const product = await unwrap(db.from("products").select("id,ean,name,active_ingredient,manufacturer_id,presentation,anvisa_registry,ncm,classification,controlled_list,cost_price,sale_price,pmc,min_stock,location_aisle,location_shelf,active,created_at,updated_at").eq("ean", data.ean).eq("active", true).maybeSingle());
    if (!product) return null;
    const stock = required(await unwrap(db.from("product_stock").select("*").eq("product_id", product.id).maybeSingle()));
    return { ...product, stock };
  });
}
