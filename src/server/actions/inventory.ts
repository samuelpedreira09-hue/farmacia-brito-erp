"use server";

import { closeInventoryInput, getInventoryInput, recordCountInput, startInventoryInput, type CloseInventoryOutput } from "@/lib/contracts";
import { fetchInventoryDetail } from "../inventory/detail";
import { readPages } from "../read-pages";
import { required, requireStockRole, runAction, unwrap } from "./run-action";

export async function startInventory(input: unknown) {
  return runAction(startInventoryInput, input, async (db, data, role) => {
    requireStockRole(role);
    return required(await unwrap(db.from("inventory_counts").insert(data).select("*").single()));
  });
}

export async function getInventory(input: unknown) {
  return runAction(getInventoryInput, input, (db, { count_id }) => fetchInventoryDetail(db, count_id));
}

export async function recordInventoryCount(input: unknown) {
  return runAction(recordCountInput, input, async (db, { count_id, lot_id, counted }, role) => {
    requireStockRole(role);
    return required(await unwrap(db.rpc("record_inventory_count", { p_count_id: count_id, p_lot_id: lot_id, p_counted: counted })));
  });
}

export async function closeInventory(input: unknown) {
  return runAction(closeInventoryInput, input, async (db, { count_id }, role): Promise<CloseInventoryOutput> => {
    requireStockRole(role);
    const result = await db.rpc("close_inventory", { p_count_id: count_id }, { count: "exact" });
    const movements = required(await unwrap(result));
    if (result.count !== null && result.count > movements.length) {
      const persisted = await readPages((from, to) => db.from("stock_movements").select("*")
        .eq("inventory_count_id", count_id).eq("type", "inventory").is("reverses_movement_id", null)
        .order("id").range(from, to));
      return { movements: persisted };
    }
    return { movements };
  });
}
