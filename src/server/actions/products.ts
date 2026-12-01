"use server";

import { getByEanInput, searchProductsInput, type GetByEanOutput } from "@/lib/contracts";
import { rankProducts, toSearchHits } from "../catalog/search";
import { readPages } from "../read-pages";
import { ActionError, required, runAction, unwrap } from "./run-action";

export async function searchProducts(input: unknown) {
  return runAction(searchProductsInput, input, async (db, data) => {
    if (data.limit < 0) throw new ActionError("VALIDATION", "O limite deve ser maior ou igual a zero.");
    if (data.limit === 0) return [];

    const products = await readPages((from, to) => db.from("products")
      .select("id,ean,name,active_ingredient,presentation,classification,sale_price,active")
      .eq("active", true).order("id").range(from, to));
    const matches = rankProducts(products, data.q, data.limit);
    if (matches.length === 0) return [];

    const stock = required(await unwrap(db.from("product_stock")
      .select("product_id,sellable_balance").in("product_id", matches.map((product) => product.id))));
    return toSearchHits(matches, stock);
  });
}

export async function getByEan(input: unknown) {
  return runAction(getByEanInput, input, async (db, data): Promise<GetByEanOutput> => {
    const product = await unwrap(db.from("products").select("*").eq("ean", data.ean).eq("active", true).maybeSingle());
    if (!product) return null;
    const stock = required(await unwrap(db.from("product_stock").select("*").eq("product_id", product.id).maybeSingle()));
    return { ...product, stock };
  });
}
