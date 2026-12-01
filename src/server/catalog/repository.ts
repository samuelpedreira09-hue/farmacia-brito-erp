import { normalizeSearch } from "../normalize-search";
import { required, unwrap, type DbClient } from "../actions/run-action";
import { rankProducts, type SearchProduct } from "./search";

const columns = "id,ean,name,active_ingredient,presentation,classification,sale_price,active";

function quoteFilterValue(value: string) {
  return '"' + value.replace(/[\\"]/g, "\\$&") + '"';
}

function nameOrIngredient(term: string, prefix: boolean) {
  // PostgREST converts '*' to '%' in LIKE patterns, even when '*' is escaped.
  const regex = term.includes("*");
  const operator = regex ? "match" : "like";
  const pattern = regex
    ? (prefix ? "^" : "") + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    : (prefix ? "" : "%") + term.replace(/[\\%_]/g, "\\$&") + "%";
  // Quoting keeps commas and parentheses inside the value of the OR filter.
  const value = quoteFilterValue(pattern);
  return `search_name.${operator}.${value},search_ingredient.${operator}.${value}`;
}

export async function searchCatalogProducts(db: DbClient, q: string, limit: number) {
  const term = normalizeSearch(q).trim();
  if (!term || limit <= 0) return [];

  const query = () => db.from("products").select(columns).eq("active", true)
    .order("search_name").order("id").limit(limit);

  const candidates = new Map<string, SearchProduct>();
  const collect = (rows: SearchProduct[]) => {
    for (const row of rows) candidates.set(row.id, row);
  };

  if (/^\d+$/.test(q)) collect(required(await unwrap(query().eq("ean", q))));
  if (candidates.size < limit) collect(required(await unwrap(query().or(nameOrIngredient(term, true)))));
  if (candidates.size < limit) collect(required(await unwrap(query().or(nameOrIngredient(term, false)))));

  return rankProducts([...candidates.values()], q, limit);
}
