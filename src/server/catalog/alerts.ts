import { daysUntil, type Alert, type AlertKind, type ListAlertsInput, type LotBalance, type Product, type ProductStock } from "@/lib/contracts";

const severity: Record<AlertKind, Alert["severity"]> = {
  expired_with_stock: "high",
  out_of_stock: "high",
  expiry_critical: "medium",
  below_min: "medium",
  expiry_warning: "low",
};
const urgency = { high: 0, medium: 1, low: 2 };
const expiryKinds = {
  expired: "expired_with_stock",
  critical: "expiry_critical",
  warning: "expiry_warning",
  ok: null,
} as const;

type AlertProduct = Pick<Product, "id" | "name" | "min_stock" | "active">;

export function buildAlerts(
  products: readonly AlertProduct[],
  stock: readonly ProductStock[],
  lots: readonly LotBalance[],
  today: string,
  input: ListAlertsInput,
): Alert[] {
  const byProduct = new Map(products.map((product) => [product.id, product]));
  const kinds = input.kinds && new Set(input.kinds);
  const alerts: Alert[] = [];

  for (const lot of lots) {
    const product = byProduct.get(lot.product_id);
    const kind = expiryKinds[lot.expiry_status];
    if (!product || lot.balance <= 0 || !kind || (kinds && !kinds.has(kind))) continue;
    alerts.push({
      kind, severity: severity[kind], product_id: product.id, product_name: product.name,
      lot_id: lot.lot_id, lot_number: lot.lot_number, expires_on: lot.expires_on,
      days_to_expiry: daysUntil(lot.expires_on, today), balance: lot.balance, min_stock: product.min_stock,
    });
  }

  for (const row of stock) {
    const product = byProduct.get(row.product_id);
    if (!product?.active || row.sellable_balance >= row.min_stock) continue;
    const kind = row.sellable_balance === 0 ? "out_of_stock" : "below_min";
    if (kinds && !kinds.has(kind)) continue;
    alerts.push({
      kind, severity: severity[kind], product_id: product.id, product_name: product.name,
      lot_id: null, lot_number: null, expires_on: null, days_to_expiry: null,
      balance: row.sellable_balance, min_stock: row.min_stock,
    });
  }

  return alerts.sort((a, b) => urgency[a.severity] - urgency[b.severity] ||
    (a.days_to_expiry ?? Infinity) - (b.days_to_expiry ?? Infinity) ||
    a.product_name.localeCompare(b.product_name, "pt-BR") ||
    a.product_id.localeCompare(b.product_id) ||
    (a.lot_id ?? "").localeCompare(b.lot_id ?? ""),
  ).slice(0, input.limit);
}
