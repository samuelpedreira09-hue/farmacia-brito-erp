import type { ExpiryStatus, LotBalance, RegisterEntryInput, StockMovement } from "@/lib/contracts";
import { unwrap, required, type DbClient } from "../actions/run-action";
import { readPages } from "../read-pages";

type Movement = Pick<StockMovement, "lot_id" | "product_id" | "type" | "quantity" | "reason"> &
  Partial<Pick<StockMovement, "sale_id" | "dispensation_id" | "nfe_import_id" | "inventory_count_id" | "transfer_group" | "reverses_movement_id" | "loss_reason_code">>;

export function registerMovements(db: DbClient, movements: Movement[]) {
  return unwrap(db.rpc("register_movements", { p_movements: movements })).then(required);
}

export function findLot(db: DbClient, lotId: string) {
  return unwrap(db.from("lots").select("*").eq("id", lotId).maybeSingle());
}

export function findMovement(db: DbClient, id: number) {
  return unwrap(db.from("stock_movements").select("*").eq("id", id).maybeSingle());
}

export function balances(db: DbClient, filters: { productId?: string; lotId?: string; positive?: boolean; expiryStatuses?: ExpiryStatus[] } = {}) {
  return readPages<LotBalance>((from, to) => {
    let query = db.from("lot_balances").select("*");
    if (filters.productId) query = query.eq("product_id", filters.productId);
    if (filters.lotId) query = query.eq("lot_id", filters.lotId);
    if (filters.positive) query = query.gt("balance", 0);
    if (filters.expiryStatuses?.length) query = query.in("expiry_status", filters.expiryStatuses);
    return query.order("lot_id").range(from, to);
  });
}

export async function fefoLots(db: DbClient, productId: string, today: string) {
  const [lots, stock] = await Promise.all([
    readPages((from, to) => db.from("lots").select("id,lot_number,created_at,expires_on")
      .eq("product_id", productId).gte("expires_on", today).order("id").range(from, to)),
    balances(db, { productId, positive: true }),
  ]);
  const byLot = new Map(stock.map((lot) => [lot.lot_id, lot.balance]));
  return lots.map((lot) => ({ ...lot, balance: byLot.get(lot.id) ?? 0 }));
}

export function databaseToday(db: DbClient) {
  return unwrap(db.rpc("app_today")).then(required);
}

export function registerEntryMovement(db: DbClient, input: RegisterEntryInput) {
  return unwrap(db.rpc("register_entry", {
    ...(input.invoice_date !== undefined ? { p_invoice_date: input.invoice_date } : {}),
    p_product_id: input.product_id,
    p_lot_number: input.lot_number,
    p_expires_on: input.expires_on,
    p_quantity: input.quantity,
    p_reason: input.reason,
    p_manufactured_on: input.manufactured_on,
    p_unit_cost: input.unit_cost,
    p_supplier_id: input.supplier_id,
    p_invoice_number: input.invoice_number,
  })).then(required);
}

export function findReversal(db: DbClient, movementId: number) {
  return unwrap(db.from("stock_movements").select("id").eq("reverses_movement_id", movementId).maybeSingle());
}

export async function restrictedProductIds(db: DbClient, productIds: readonly string[]) {
  const restricted = new Set<string>();
  const batchSize = 100;
  for (let start = 0; start < productIds.length; start += batchSize) {
    const batch = productIds.slice(start, start + batchSize);
    const rows = required(await unwrap(db.from("products").select("id").in("id", batch)
      .in("classification", ["controlled", "antimicrobial"])));
    for (const row of rows) restricted.add(row.id);
  }
  return restricted;
}
