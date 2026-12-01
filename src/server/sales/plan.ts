import type { Product, RegisterSaleInput } from "@/lib/contracts";
import { ActionError } from "../actions/run-action";
import { planFefo } from "../stock/fefo";

type SaleProduct = Pick<Product, "id" | "name" | "classification" | "active">;
export type SaleLot = Parameters<typeof planFefo>[0][number] & { product_id: string };

export function planSaleLines(
  items: RegisterSaleInput["items"], products: readonly SaleProduct[], lots: readonly SaleLot[], today: string,
) {
  const catalog = new Map(products.map((product) => [product.id, product]));
  const byProduct = new Map<string, SaleLot[]>();
  for (const lot of lots) {
    let group = byProduct.get(lot.product_id);
    if (!group) {
      group = [];
      byProduct.set(lot.product_id, group);
    }
    group.push(lot);
  }

  const demand = new Map<string, number>();
  for (const { product_id, quantity } of items) {
    demand.set(product_id, (demand.get(product_id) ?? 0) + quantity);
  }

  return [...demand].sort(([a], [b]) => a.localeCompare(b)).map(([product_id, quantity]) => {
    const product = catalog.get(product_id);
    if (!product?.active) throw new ActionError("NOT_FOUND", "Produto da venda não encontrado ou inativo.");
    if (product.classification === "controlled" || product.classification === "antimicrobial" || product.classification === "glp1") {
      throw new ActionError("RT_REQUIRED", `${product.name} exige receita e dispensação pelo farmacêutico RT.`);
    }
    const plan = planFefo(byProduct.get(product_id) ?? [], quantity, today);
    if (plan.shortfall > 0) {
      throw new ActionError("INSUFFICIENT_STOCK", `Saldo insuficiente para ${product.name}.`);
    }
    return {
      product_id, quantity,
      allocations: plan.allocations.map((lot) => ({ lot_id: lot.lot_id, quantity: lot.quantity })),
    };
  });
}
