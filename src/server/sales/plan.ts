import { planOrderLines, type OrderLot } from "../stock/order";

export type SaleLot = OrderLot;

export function planSaleLines(
  items: Parameters<typeof planOrderLines>[0],
  products: Parameters<typeof planOrderLines>[1],
  lots: readonly SaleLot[],
  today: string,
) {
  return planOrderLines(items, products, lots, today, "sale");
}
