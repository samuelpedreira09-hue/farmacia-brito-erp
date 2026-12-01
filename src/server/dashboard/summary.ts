import { z } from "zod";
import type { DashboardSummary } from "@/lib/contracts";

const numeric = z.union([z.number(), z.string().regex(/^-?\d+(?:\.\d+)?$/).transform(Number)]).pipe(z.number());
const count = numeric.pipe(z.number().int().nonnegative());

const dashboardSchema = z.object({
  stock_value: numeric,
  expiring_30: count,
  expiring_60: count,
  expiring_90: count,
  losses_month_value: numeric,
  stockouts: count,
  expiry_timeline: z.array(z.object({
    week_start: z.iso.date(),
    lots: count,
    units: count,
    value: numeric,
  })),
  action_today: z.object({
    expired_to_remove: count,
    below_min: count,
    controlled_pending: count,
  }),
  top_idle: z.array(z.object({
    product_id: z.uuid(),
    product_name: z.string(),
    days_without_sale: numeric.pipe(z.number().int()),
    balance: count,
    value: numeric,
  })),
});

export function parseDashboardSummary(value: unknown): DashboardSummary {
  return dashboardSchema.parse(value);
}
