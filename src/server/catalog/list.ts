import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, ListProductsInput, ListProductsOutput, ProductRow } from "@/lib/contracts";
import { normalizeSearch } from "../normalize-search";
import { stableSort, likePattern, regexPattern, readPage } from "../page-query";
import type { DbClient } from "../actions/run-action";

// Migration 0200 is available locally. Remove this extension when the shared types include the view.
type ProductViewRow = { [Key in keyof ProductRow]: ProductRow[Key] } & {
  manufacturer_id: string | null;
  search_text: string;
};
type CatalogDatabase = {
  public: Database["public"] & {
    Views: Database["public"]["Views"] & {
      v_product_rows: { Row: ProductViewRow; Relationships: [] };
    };
  };
};

const columns = "id,ean,name,active_ingredient,presentation,classification,controlled_list,sale_price,pmc,min_stock,active,manufacturer_name,location,total_balance,sellable_balance,next_expiry,below_min";
const sortKeys = new Set(columns.split(","));

export async function fetchProductPage(db: DbClient, input: ListProductsInput): Promise<ListProductsOutput> {
  const catalogDb = db as unknown as SupabaseClient<CatalogDatabase>;
  const query = catalogDb.from("v_product_rows").select(columns, { count: "exact" });
  if (input.classification?.length) query.in("classification", input.classification);
  if (input.active !== undefined) query.eq("active", input.active);
  if (input.below_min !== undefined) query.eq("below_min", input.below_min);
  if (input.manufacturer_id) query.eq("manufacturer_id", input.manufacturer_id);
  if (input.q) {
    const term = normalizeSearch(input.q);
    if (term.includes("*")) query.regexMatch("search_text", regexPattern(term));
    else query.ilike("search_text", likePattern(term));
  }
  for (const { id, desc } of stableSort(input, sortKeys, [{ id: "name", desc: false }], { id: "id", desc: false })) {
    query.order(id, { ascending: !desc });
  }
  return readPage<ProductRow>(input, (from, to) => query.range(from, to));
}
