"use server";

import { cancelDispensationInput, createDispensationInput, finalizeDispensationInput, listDispensationsInput } from "@/lib/contracts";
import { fetchDispensationPage } from "../dispensation/list";
import { loadOrderStock, planOrderLines } from "../stock/order";
import { required, runAction, unwrap } from "./run-action";

export async function createDispensation(input: unknown) {
  return runAction(createDispensationInput, input, async (db, { prescription, items }) => {
    const { products, lots, today } = await loadOrderStock(db, items);
    const lines = planOrderLines(items, products, lots, today, "dispensation");
    return required(await unwrap(db.rpc("create_dispensation", { p_prescription: prescription, p_lines: lines })));
  });
}

export async function finalizeDispensation(input: unknown) {
  return runAction(finalizeDispensationInput, input, async (db, { dispensation_id }) =>
    required(await unwrap(db.rpc("finalize_dispensation", { p_dispensation_id: dispensation_id }))),
  );
}

export async function cancelDispensation(input: unknown) {
  return runAction(cancelDispensationInput, input, async (db, { dispensation_id }) =>
    required(await unwrap(db.rpc("cancel_dispensation", { p_dispensation_id: dispensation_id }))),
  );
}

export async function listDispensations(input: unknown) {
  return runAction(listDispensationsInput, input, fetchDispensationPage);
}
