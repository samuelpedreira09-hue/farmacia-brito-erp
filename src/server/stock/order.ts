import type { Product } from "@/lib/contracts";
import { ActionError, required, unwrap, type DbClient } from "../actions/run-action";
import { readPages } from "../read-pages";
import { planFefo } from "./fefo";
import { databaseToday } from "./repository";

type OrderProduct = Pick<Product, "id" | "name" | "classification" | "active">;
export type OrderLot = Parameters<typeof planFefo>[0][number] & { product_id: string };
type Demand = { product_id: string; quantity: number };
type OrderKind = "sale" | "dispensation";

export function requireSellableProduct(product: Pick<OrderProduct, "name" | "classification">) {
  if (["controlled", "antimicrobial", "glp1"].includes(product.classification)) {
    throw new ActionError("RT_REQUIRED", `${product.name} exige receita e dispensação pelo farmacêutico RT.`);
  }
}

export function planOrderLines(
  items: readonly Demand[], products: readonly OrderProduct[], lots: readonly OrderLot[], today: string, kind: OrderKind,
) {
  const catalog = new Map(products.map((product) => [product.id, product]));
  const byProduct = new Map<string, OrderLot[]>();
  for (const lot of lots) {
    const group = byProduct.get(lot.product_id);
    if (group) group.push(lot);
    else byProduct.set(lot.product_id, [lot]);
  }
  const demand = new Map<string, number>();
  for (const { product_id, quantity } of items) {
    demand.set(product_id, (demand.get(product_id) ?? 0) + quantity);
  }

  return [...demand].sort(([a], [b]) => a.localeCompare(b)).map(([product_id, quantity]) => {
    const product = catalog.get(product_id);
    if (!product?.active) {
      const operation = kind === "sale" ? "venda" : "dispensação";
      throw new ActionError("NOT_FOUND", `Produto da ${operation} não encontrado ou inativo.`);
    }
    if (kind === "sale") requireSellableProduct(product);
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

export async function loadOrderStock(db: DbClient, items: readonly Demand[]) {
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
  return {
    products: required(products),
    lots: lots.map((lot) => ({ ...lot, balance: byId.get(lot.id) ?? 0 })),
    today,
  };
}
