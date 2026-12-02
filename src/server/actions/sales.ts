"use server";

import { cancelSaleInput, registerSaleInput } from "@/lib/contracts";
import { planSaleLines } from "../sales/plan";
import { loadOrderStock } from "../stock/order";
import { ActionError, requireCounterRole, required, runAction, unwrap } from "./run-action";

export async function registerSale(input: unknown) {
  return runAction(registerSaleInput, input, async (db, { items }, role) => {
    requireCounterRole(role);
    const { products, lots, today } = await loadOrderStock(db, items);
    const lines = planSaleLines(items, products, lots, today);
    return required(await unwrap(db.rpc("register_sale", { p_lines: lines })));
  });
}

export async function cancelSale(input: unknown) {
  return runAction(cancelSaleInput, input, async (db, { sale_id, reason }, role) => {
    requireCounterRole(role);
    const { data, error } = await db.rpc("cancel_sale", { p_sale_id: sale_id, p_reason: reason });
    if (error?.code === "P0003") throw new ActionError("FORBIDDEN", error.message);
    return required(await unwrap({ data, error }));
  });
}
