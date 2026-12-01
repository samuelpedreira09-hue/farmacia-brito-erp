"use server";

import {
  createProductInput, getByEanInput, getProductInput, listProductsInput, searchProductsInput, updateProductInput,
  type ActionResult, type GetByEanOutput, type ProductMutationOutput,
} from "@/lib/contracts";
import { fetchProductDetail, productColumns } from "../catalog/detail";
import { fetchProductPage } from "../catalog/list";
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
    const product = await unwrap(db.from("products").select(productColumns).eq("ean", data.ean).eq("active", true).maybeSingle());
    if (!product) return null;
    const stock = required(await unwrap(db.from("product_stock").select("*").eq("product_id", product.id).maybeSingle()));
    return { ...product, stock };
  });
}

export async function getProduct(input: unknown) {
  return runAction(getProductInput, input, (db, data) => fetchProductDetail(db, data.id));
}

export async function createProduct(input: unknown): Promise<ActionResult<ProductMutationOutput>> {
  return runAction(createProductInput, input, async (db, data) =>
    required(await unwrap(db.from("products").insert(data).select(productColumns).single())),
  );
}

export async function updateProduct(input: unknown): Promise<ActionResult<ProductMutationOutput>> {
  return runAction(updateProductInput, input, async (db, data) => {
    const { id, ...fields } = data;
    const patch: Partial<typeof fields> = { ...fields };
    for (const key of Object.keys(patch) as (keyof typeof patch)[]) {
      if (patch[key] === undefined || !Object.hasOwn(Object(input), key)) delete patch[key];
    }
    const products = db.from("products");
    const query = Object.keys(patch).length === 0
      ? products.select(productColumns).eq("id", id)
      : products.update(patch).eq("id", id).select(productColumns);
    return required(await unwrap(query.maybeSingle()));
  });
}

export async function listProducts(input: unknown) {
  return runAction(listProductsInput, input, fetchProductPage);
}
