import type { InventoryDetail, InventoryLine, LotRow } from "@/lib/contracts";
import { required, unwrap, type DbClient } from "../actions/run-action";
import { readPages } from "../read-pages";

type InventoryLot = Pick<LotRow, "lot_id" | "product_id" | "product_name" | "lot_number" | "expires_on" | "balance">;
type Count = { lot_id: string; counted: number };
const columns = "lot_id,product_id,product_name,lot_number,expires_on,balance";

export function buildInventoryLines(lots: readonly InventoryLot[], counts: readonly Count[]): InventoryLine[] {
  const byLot = new Map(counts.map((count) => [count.lot_id, count.counted]));
  return lots.map(({ balance, ...lot }) => {
    const counted = byLot.get(lot.lot_id) ?? null;
    return { ...lot, system_balance: balance, counted, difference: counted === null ? null : counted - balance };
  }).sort((a, b) => a.product_name.localeCompare(b.product_name, "pt-BR") ||
    a.expires_on.localeCompare(b.expires_on) || a.lot_number.localeCompare(b.lot_number, "pt-BR") ||
    a.lot_id.localeCompare(b.lot_id));
}

async function fetchLots(db: DbClient, field: "lot_id" | "product_id", ids: readonly string[]) {
  const result: InventoryLot[] = [];
  for (let start = 0; start < ids.length; start += 50) {
    const batch = ids.slice(start, start + 50);
    const rows = await readPages((from, to) => {
      const query = db.from("v_lot_rows").select(columns).in(field, batch);
      if (field === "product_id") query.gt("balance", 0);
      return query.order("lot_id").range(from, to);
    });
    result.push(...rows);
  }
  return result;
}

export async function fetchInventoryDetail(db: DbClient, id: string): Promise<InventoryDetail> {
  const count = required(await unwrap(db.from("inventory_counts").select("*").eq("id", id).maybeSingle()));
  const [items, starter] = await Promise.all([
    readPages((from, to) => db.from("inventory_count_items").select("lot_id,product_id,counted")
      .eq("count_id", id).order("id").range(from, to)),
    unwrap(db.from("profiles").select("full_name").eq("id", count.started_by).maybeSingle()),
  ]);
  const [withBalance, alreadyCounted] = await Promise.all([
    fetchLots(db, "product_id", [...new Set(items.map((item) => item.product_id))]),
    fetchLots(db, "lot_id", items.map((item) => item.lot_id)),
  ]);
  const lotsById = new Map([...withBalance, ...alreadyCounted].map((lot) => [lot.lot_id, lot]));
  return {
    id: count.id, description: count.description, status: count.status,
    started_at: count.started_at, started_by_name: starter?.full_name ?? "",
    lines: buildInventoryLines([...lotsById.values()], items),
  };
}
