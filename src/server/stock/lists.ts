import { daysUntil, type ListLotsInput, type ListMovementsInput, type LotRow, type MovementRow, type Page, type PageQuery } from "@/lib/contracts";
import { type DbClient } from "../actions/run-action";
import { normalizeSearch } from "../normalize-search";
import { readPages } from "../read-pages";
import { balances, databaseToday, productRows } from "./repository";

function pageRows<T extends object>(rows: T[], input: PageQuery): Page<T> {
  rows.sort((a, b) => {
    for (const { id, desc } of input.sort) {
      if (!Object.hasOwn(a, id) || !Object.hasOwn(b, id)) continue;
      const left = a[id as keyof T];
      const right = b[id as keyof T];
      const order = typeof left === "number" && typeof right === "number"
        ? left - right
        : String(left ?? "").localeCompare(String(right ?? ""), "pt-BR");
      if (order) return desc ? -order : order;
    }
    return 0;
  });
  const start = (input.page - 1) * input.pageSize;
  return { rows: rows.slice(start, start + input.pageSize), total: rows.length, page: input.page, pageSize: input.pageSize };
}

export async function listLotRows(db: DbClient, input: ListLotsInput) {
  const [lots, products, today] = await Promise.all([
    balances(db, { productId: input.product_id, positive: input.only_with_balance }),
    productRows(db),
    databaseToday(db),
  ]);
  const byId = new Map(products.map((product) => [product.id, product]));
  const q = normalizeSearch(input.q ?? "");
  const rows: LotRow[] = [];
  for (const lot of lots) {
    if (input.expiry_status?.length && !input.expiry_status.includes(lot.expiry_status)) continue;
    const product = byId.get(lot.product_id);
    if (!product || ![lot.lot_number, product.name, product.ean ?? ""].some((value) => normalizeSearch(value).includes(q))) continue;
    rows.push({
      ...lot, product_name: product.name, product_ean: product.ean, classification: product.classification,
      days_to_expiry: daysUntil(lot.expires_on, today),
      location: [product.location_aisle, product.location_shelf].filter(Boolean).join(" / ") || null,
    });
  }
  return pageRows(rows, input);
}

export async function listMovementRows(db: DbClient, input: ListMovementsInput) {
  const [movements, products, lots, users] = await Promise.all([
    readPages((from, to) => {
      let query = db.from("stock_movements").select("*");
      if (input.product_id) query = query.eq("product_id", input.product_id);
      if (input.lot_id) query = query.eq("lot_id", input.lot_id);
      if (input.types?.length) query = query.in("type", input.types);
      if (input.from) query = query.gte("occurred_at", `${input.from}T00:00:00-03:00`);
      if (input.to) {
        const next = new Date(`${input.to}T00:00:00Z`);
        next.setUTCDate(next.getUTCDate() + 1);
        query = query.lt("occurred_at", `${next.toISOString().slice(0, 10)}T00:00:00-03:00`);
      }
      return query.order("occurred_at", { ascending: false }).order("id", { ascending: false }).range(from, to);
    }),
    productRows(db),
    balances(db),
    readPages((from, to) => db.from("profiles").select("id,full_name").order("id").range(from, to)),
  ]);
  const productNames = new Map(products.map((row) => [row.id, row.name]));
  const lotNumbers = new Map(lots.map((row) => [row.lot_id, row.lot_number]));
  const userNames = new Map(users.map((row) => [row.id, row.full_name]));
  const q = normalizeSearch(input.q ?? "");
  const rows: MovementRow[] = movements.map((row) => ({
    ...row, product_name: productNames.get(row.product_id) ?? "",
    lot_number: lotNumbers.get(row.lot_id) ?? "", user_name: userNames.get(row.user_id) ?? "",
  })).filter((row) => [row.product_name, row.lot_number, row.user_name, row.reason]
    .some((value) => normalizeSearch(value).includes(q)));
  return pageRows(rows, input);
}
