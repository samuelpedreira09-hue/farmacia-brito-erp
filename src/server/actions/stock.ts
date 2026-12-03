"use server";

import {
  consumeFefoInput, listLotsInput, listMovementsInput, planFefoInput, registerEntryInput, registerLotMovementInput,
  reverseMovementInput, writeOffExpiredInput, type ConsumeFefoOutput, type WriteOffExpiredOutput,
} from "@/lib/contracts";
import { planFefo as planAllocations } from "../stock/fefo";
import { listLotRows, listMovementRows } from "../stock/lists";
import { requireSellableProduct } from "../stock/order";
import { balances, databaseToday, fefoLots, findLot, findMovement, findReversal, registerEntryMovement, registerMovements, restrictedProductIds } from "../stock/repository";
import { ActionError, requireCounterRole, required, requireStockRole, runAction, unwrap, type DbClient } from "./run-action";

export async function registerEntry(input: unknown) {
  return runAction(registerEntryInput, input, (db, data, role) => {
    requireStockRole(role);
    return registerEntryMovement(db, data);
  });
}

async function loadPlan(db: DbClient, input: { product_id: string; quantity: number }) {
  const today = await databaseToday(db);
  return planAllocations(await fefoLots(db, input.product_id, today), input.quantity, today);
}

export async function planFefo(input: unknown) {
  return runAction(planFefoInput, input, loadPlan);
}

export async function consumeFefo(input: unknown) {
  return runAction(consumeFefoInput, input, async (db, data, role): Promise<ConsumeFefoOutput> => {
    if (data.type === "sale") {
      requireCounterRole(role);
      const product = required(await unwrap(db.from("products").select("name,classification")
        .eq("id", data.product_id).eq("active", true).maybeSingle()));
      requireSellableProduct(product);
    } else {
      requireStockRole(role);
    }
    const plan = await loadPlan(db, data);
    if (plan.shortfall > 0) throw new ActionError("INSUFFICIENT_STOCK");
    const movements = await registerMovements(db, plan.allocations.map((lot) => ({
      lot_id: lot.lot_id, product_id: data.product_id, quantity: -lot.quantity,
      type: data.type, reason: data.reason, sale_id: data.sale_id, loss_reason_code: data.loss_reason_code,
    })));
    return { movements };
  });
}

export async function registerLotMovement(input: unknown) {
  return runAction(registerLotMovementInput, input, async (db, data, role) => {
    requireStockRole(role);
    const lot = required(await findLot(db, data.lot_id));
    const [movement] = await registerMovements(db, [{ ...data, product_id: lot.product_id }]);
    if (!movement) throw new ActionError("INTERNAL");
    return movement;
  });
}

export async function reverseMovement(input: unknown) {
  return runAction(reverseMovementInput, input, async (db, data, role) => {
    const original = required(await findMovement(db, data.movement_id));
    if (original.type === "sale" || original.type === "return") requireCounterRole(role);
    else requireStockRole(role);
    if (original.reverses_movement_id !== null) {
      throw new ActionError("BUSINESS_RULE", "Não é permitido estornar um estorno.");
    }
    const alreadyReversed = () => new ActionError("BUSINESS_RULE", "Este movimento já foi estornado.");
    if (await findReversal(db, original.id)) throw alreadyReversed();
    const [movement] = await registerMovements(db, [{
      lot_id: original.lot_id, product_id: original.product_id, type: original.type,
      quantity: -original.quantity, reason: data.reason, reverses_movement_id: original.id,
      sale_id: original.sale_id, dispensation_id: original.dispensation_id,
      nfe_import_id: original.nfe_import_id, inventory_count_id: original.inventory_count_id,
      transfer_group: original.transfer_group,
    }]).catch((error: unknown) => {
      if (error instanceof ActionError && error.code === "CONFLICT") throw alreadyReversed();
      throw error;
    });
    if (!movement) throw new ActionError("INTERNAL");
    return movement;
  });
}

export async function writeOffExpired(input: unknown) {
  return runAction(writeOffExpiredInput, input, async (db, data, role): Promise<WriteOffExpiredOutput> => {
    requireStockRole(role);
    if (data.lot_id) required(await findLot(db, data.lot_id));
    const lots = await balances(db, { lotId: data.lot_id, expiryStatuses: ["expired"], positive: true });
    const productIds = [...new Set(lots.map((lot) => lot.product_id))];
    const restricted = role === "pharmacist" ? new Set<string>() : await restrictedProductIds(db, productIds);
    const skipped = lots.filter((lot) => restricted.has(lot.product_id));
    const skippedIds = new Set(skipped.map((lot) => lot.lot_id));
    const batch = lots.filter((lot) => !skippedIds.has(lot.lot_id)).map((lot) => ({
      lot_id: lot.lot_id, product_id: lot.product_id, type: "expiry" as const,
      quantity: -lot.balance, reason: data.reason,
    }));
    return { movements: batch.length ? await registerMovements(db, batch) : [], skipped_rt_required: [...skippedIds] };
  });
}

export async function listLots(input: unknown) {
  return runAction(listLotsInput, input, listLotRows);
}

export async function listMovements(input: unknown) {
  return runAction(listMovementsInput, input, listMovementRows);
}
