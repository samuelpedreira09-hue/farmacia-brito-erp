import { z } from "zod";
import type { NfeDraft, NfeImport, NfeImportItem, NfeItemSuggestion, NfeRow, PageQuery } from "@/lib/contracts";
import { required, unwrap, type DbClient } from "../actions/run-action";
import { normalizeSearch } from "../normalize-search";
import { readPage, regexPattern, stableSort } from "../page-query";
import { readPages } from "../read-pages";

function quotePostgrestValue(value: string) {
  return '"' + value.replace(/[\\"]/g, "\\$&") + '"';
}

const productColumns = "id,name,ean,presentation,classification,search_name";
const emitterSchema = z.object({ emit: z.object({ legal_name: z.string().min(1) }) });
type SuggestedProduct = NonNullable<NfeItemSuggestion["suggested_product"]> & { search_name: string };
type LookupItem = Pick<NfeImportItem, "ean" | "description" | "matched_product_id">;

export function supplierName(note: Pick<NfeImport, "parsed" | "supplier_cnpj">) {
  return emitterSchema.safeParse(note.parsed).data?.emit.legal_name ?? `Fornecedor ${note.supplier_cnpj}`;
}

export async function candidateProducts(db: DbClient, items: readonly LookupItem[]) {
  type Field = "ean" | "search_name" | "id";
  const candidates = new Map<string, SuggestedProduct>();
  const matches: Record<Field, string[]> = {
    ean: items.flatMap((item) => item.ean ? [item.ean] : []),
    search_name: items.map((item) => normalizeSearch(item.description)),
    id: items.flatMap((item) => item.matched_product_id ? [item.matched_product_id] : []),
  };
  for (const field of Object.keys(matches) as Field[]) {
    const values = [...new Set(matches[field])];
    for (let start = 0; start < values.length; start += 25) {
      const batch = values.slice(start, start + 25);
      const rows = await readPages((from, to) => db.from("products").select(productColumns)
        .filter(field, "in", `(${batch.map(quotePostgrestValue).join(",")})`).order("id").range(from, to));
      for (const row of rows) candidates.set(row.id, row);
    }
  }
  return [...candidates.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export function buildNfeDraft(note: NfeImport, items: NfeImportItem[], products: SuggestedProduct[]): NfeDraft {
  const byId = new Map(products.map((product) => [product.id, product]));
  const byEan = new Map(products.filter(({ ean }) => ean).map((product) => [product.ean, product]));
  const byName = new Map<string, SuggestedProduct>();
  for (const product of products) {
    if (!byName.has(product.search_name)) byName.set(product.search_name, product);
  }
  return {
    import: note,
    supplier: { id: note.supplier_id, cnpj: note.supplier_cnpj, legal_name: supplierName(note), exists: note.supplier_id !== null },
    items: items.map((item) => {
      const name = normalizeSearch(item.description);
      const product = (item.matched_product_id ? byId.get(item.matched_product_id) : undefined)
        ?? byEan.get(item.ean) ?? byName.get(name);
      if (!product) return { item, suggested_product: null, match: null };
      const { search_name, ...suggested_product } = product;
      const match = item.ean && product.ean === item.ean ? "ean" : search_name === name ? "name" : null;
      return { item, suggested_product, match };
    }),
  };
}

export async function fetchNfeDraft(db: DbClient, id: string) {
  const note = required(await unwrap(db.from("nfe_imports").select("*").eq("id", id).maybeSingle()));
  const items = await readPages((from, to) => db.from("nfe_import_items").select("*")
    .eq("nfe_import_id", id).order("item_number").range(from, to));
  return buildNfeDraft(note, items, await candidateProducts(db, items));
}

type NfeListRow = Omit<NfeRow, "supplier_name" | "items_count"> &
  Pick<NfeImport, "parsed" | "supplier_cnpj">;
const listColumns = "id,access_key,number,series,issued_at,status,total_amount,created_at,supplier_cnpj,parsed";
const sortKeys = new Set(["id", "access_key", "number", "series", "issued_at", "status", "total_amount", "created_at"]);

export async function fetchNfePage(db: DbClient, input: PageQuery) {
  const query = db.from("nfe_imports").select(listColumns, { count: "exact" });
  if (input.q) {
    const pattern = regexPattern(input.q).replace(/[\\"]/g, "\\$&");
    query.or(`number.imatch."${pattern}",access_key.imatch."${pattern}",supplier_cnpj.imatch."${pattern}"`);
  }
  for (const { id, desc } of stableSort(input, sortKeys, [{ id: "created_at", desc: true }], { id: "id", desc: false })) {
    query.order(id, { ascending: !desc });
  }
  const page = await readPage<NfeListRow>(input, (from, to) => query.range(from, to));
  const counts = new Map<string, number>();
  const ids = page.rows.map((row) => row.id);
  for (let start = 0; start < ids.length; start += 50) {
    const batch = ids.slice(start, start + 50);
    const items = await readPages((from, to) => db.from("nfe_import_items").select("nfe_import_id")
      .in("nfe_import_id", batch).order("id").range(from, to));
    for (const item of items) counts.set(item.nfe_import_id, (counts.get(item.nfe_import_id) ?? 0) + 1);
  }
  return {
    ...page,
    rows: page.rows.map(({ parsed, supplier_cnpj, ...row }): NfeRow => ({
      ...row,
      supplier_name: supplierName({ parsed, supplier_cnpj }),
      items_count: counts.get(row.id) ?? 0,
    })),
  };
}
