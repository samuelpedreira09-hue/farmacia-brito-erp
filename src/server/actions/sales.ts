"use server";

import { cancelSaleInput, registerSaleInput } from "@/lib/contracts";
import { readPages } from "../read-pages";
import { planSaleLines } from "../sales/plan";
import { databaseToday } from "../stock/repository";
import { ActionError, required, runAction, unwrap } from "./run-action";

export async function registerSale(input: unknown) {
  return runAction(registerSaleInput, input, async (db, { items }) => {
    const ids = [...new Set(items.map((item) => item.product_id))];
    const today = await databaseToday(db);
    const [products, lots, balances] = await Promise.all([
      unwrap(db.from("products").select("id,name,classification,active").in("id", ids)),
      readPages((from, to) => db.from("lots").select("id,product_id,lot_number,expires_on,created_at")
        .in("product_id", ids).gte("expires_on", today).order("id").range(from, to)),
      readPages((from, to) => db.from("lot_balances").select("lot_id,balance")
        .in("product_id", ids).gt("balance", 0).gte("expires_on", today).order("lot_id").range(from, to)),
    ]);
    const byId = new Map(balances.map(({ lot_id, balance }) => [lot_id, balance]));
    const lines = planSaleLines(items, required(products), lots.map((lot) => ({ ...lot, balance: byId.get(lot.id) ?? 0 })), today);
    return required(await unwrap(db.rpc("register_sale", { p_lines: lines })));
  });
}

export async function cancelSale(input: unknown) {
  return runAction(cancelSaleInput, input, async (db, { sale_id, reason }) => {
    const { data, error } = await db.rpc("cancel_sale", { p_sale_id: sale_id, p_reason: reason });
    if (error?.code === "P0003") throw new ActionError("FORBIDDEN", error.message);
    return required(await unwrap({ data, error }));
  });
}
