"use server";

import { cancelDispensationInput, createDispensationInput, finalizeDispensationInput, listDispensationsInput } from "@/lib/contracts";
import { fetchDispensationPage } from "../dispensation/list";
import { loadOrderStock, planOrderLines } from "../stock/order";
import { ActionError, requireCounterRole, required, runAction, unwrap } from "./run-action";

export async function createDispensation(input: unknown) {
  return runAction(createDispensationInput, input, async (db, { prescription, items }, role) => {
    requireCounterRole(role);
    const { products, lots, today } = await loadOrderStock(db, items);
    const antimicrobialIds = new Set(products.filter(({ classification }) => classification === "antimicrobial").map(({ id }) => id));
    const prolongedUse = new Map<string, boolean | undefined>();
    for (const item of items) {
      if (!antimicrobialIds.has(item.product_id)) continue;
      if (prolongedUse.has(item.product_id) && prolongedUse.get(item.product_id) !== item.prolonged_use) {
        throw new ActionError("BUSINESS_RULE", "Informe o mesmo uso prolongado para itens do mesmo antimicrobiano.");
      }
      prolongedUse.set(item.product_id, item.prolonged_use);
    }
    const lines = planOrderLines(items, products, lots, today, "dispensation").map((line) => ({
      ...line, prolonged_use: prolongedUse.get(line.product_id),
    }));
    return required(await unwrap(db.rpc("create_dispensation", { p_prescription: prescription, p_lines: lines })));
  });
}

export async function finalizeDispensation(input: unknown) {
  return runAction(finalizeDispensationInput, input, async (db, { dispensation_id }, role) => {
    if (role !== "pharmacist") throw new ActionError("RT_REQUIRED", "Somente o farmacêutico RT pode finalizar a dispensação.");
    return required(await unwrap(db.rpc("finalize_dispensation", { p_dispensation_id: dispensation_id })));
  });
}

export async function cancelDispensation(input: unknown) {
  return runAction(cancelDispensationInput, input, async (db, { dispensation_id }, role) => {
    requireCounterRole(role);
    return required(await unwrap(db.rpc("cancel_dispensation", { p_dispensation_id: dispensation_id })));
  });
}

export async function listDispensations(input: unknown) {
  return runAction(listDispensationsInput, input, (db, data, role) => {
    requireCounterRole(role);
    return fetchDispensationPage(db, data);
  });
}
