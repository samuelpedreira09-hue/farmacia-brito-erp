"use server";

import { listAlertsInput } from "@/lib/contracts";
import { buildAlerts } from "../catalog/alerts";
import { readPages } from "../read-pages";
import { balances, databaseToday } from "../stock/repository";
import { ActionError, runAction } from "./run-action";

export async function listAlerts(input: unknown) {
  return runAction(listAlertsInput, input, async (db, data) => {
    if (data.limit < 0) throw new ActionError("VALIDATION", "O limite deve ser maior ou igual a zero.");
    if (data.limit === 0 || data.kinds?.length === 0) return [];

    const [products, stock, lots, today] = await Promise.all([
      readPages((from, to) => db.from("products").select("id,name,min_stock,active").order("id").range(from, to)),
      readPages((from, to) => db.from("product_stock").select("*").eq("below_min", true).order("product_id").range(from, to)),
      balances(db, { positive: true, expiryStatuses: ["expired", "critical", "warning"] }),
      databaseToday(db),
    ]);
    return buildAlerts(products, stock, lots, today, data);
  });
}
