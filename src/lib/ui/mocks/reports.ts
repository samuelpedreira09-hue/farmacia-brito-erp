/**
 * Mocks de reports.* (F3, ADR-021) com a MESMA assinatura dos contratos de api-f3.ts.
 * Enquanto as actions reais não saem do T2, as telas de /relatorios usam estes dados fixos
 * de farmácia brasileira (8–12 linhas) validadas pelo schema do contrato (falha fechada).
 */
import {
  fail,
  ok,
  reportAbcInput,
  reportLossesInput,
  reportPurchaseSuggestionInput,
  reportTurnoverInput,
  type AbcRow,
  type ActionResult,
  type LossRow,
  type PurchaseSuggestionRow,
  type TurnoverRow,
} from "@/lib/contracts";

const delay = () => (process.env.NODE_ENV === "test" ? Promise.resolve() : new Promise((r) => setTimeout(r, 180)));

const round4 = (value: number) => Math.round(value * 10_000) / 10_000;

/** Ids fixos no formato UUID (só para exercitar a UI; o banco real devolve os seus). */
const pid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const supplierId = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// ---------------------------------------------------------------- Curva ABC
const ABC_SEED: { name: string; units: number; revenue: number }[] = [
  { name: "Losartana potássica 50 mg — 30 comprimidos", units: 412, revenue: 4_804.4 },
  { name: "Dipirona monoidratada 500 mg — 20 comprimidos", units: 398, revenue: 3_900.2 },
  { name: "Metformina 850 mg — 30 comprimidos", units: 356, revenue: 3_204.9 },
  { name: "Omeprazol 20 mg — 28 cápsulas", units: 311, revenue: 2_642.7 },
  { name: "Amoxicilina 500 mg — 21 cápsulas", units: 248, revenue: 2_136.8 },
  { name: "Sinvastatina 20 mg — 30 comprimidos", units: 205, revenue: 1_618.5 },
  { name: "Decongex Plus — 20 comprimidos", units: 190, revenue: 1_204.6 },
  { name: "Prednisona 20 mg — 10 comprimidos", units: 162, revenue: 801.9 },
  { name: "Clonazepam 2 mg — 30 comprimidos", units: 88, revenue: 457.6 },
  { name: "Glifage XR 500 mg — 30 comprimidos", units: 47, revenue: 224.3 },
];

const ABC_TOTAL_REVENUE = ABC_SEED.reduce((sum, row) => sum + row.revenue, 0);

/** Classe A até 80% do faturamento acumulado, B até 95%, C o restante. */
export const MOCK_ABC_ROWS: AbcRow[] = (() => {
  let cumulative = 0;
  return ABC_SEED.map((row, index) => {
    const share = row.revenue / ABC_TOTAL_REVENUE;
    cumulative += share;
    const abc_class: AbcRow["abc_class"] = cumulative <= 0.8 ? "A" : cumulative <= 0.95 ? "B" : "C";
    return {
      product_id: pid(index + 1),
      product_name: row.name,
      units: row.units,
      revenue: row.revenue,
      share: round4(share),
      cumulative_share: round4(Math.min(cumulative, 1)),
      abc_class,
    };
  });
})();

// ------------------------------------------------------- Giro e cobertura
export const MOCK_TURNOVER_ROWS: TurnoverRow[] = [
  { product_id: pid(1), product_name: "Losartana potássica 50 mg — 30 comprimidos", units_sold: 412, sellable_balance: 96, avg_daily_sales: 13.7, coverage_days: 7, turnover: 4.3 },
  { product_id: pid(2), product_name: "Dipirona monoidratada 500 mg — 20 comprimidos", units_sold: 398, sellable_balance: 42, avg_daily_sales: 13.3, coverage_days: 3, turnover: 9.5 },
  { product_id: pid(3), product_name: "Metformina 850 mg — 30 comprimidos", units_sold: 356, sellable_balance: 210, avg_daily_sales: 11.9, coverage_days: 18, turnover: 1.7 },
  { product_id: pid(4), product_name: "Omeprazol 20 mg — 28 cápsulas", units_sold: 311, sellable_balance: 65, avg_daily_sales: 10.4, coverage_days: 6, turnover: 4.8 },
  { product_id: pid(5), product_name: "Amoxicilina 500 mg — 21 cápsulas", units_sold: 248, sellable_balance: 130, avg_daily_sales: 8.3, coverage_days: 16, turnover: 1.9 },
  { product_id: pid(6), product_name: "Sinvastatina 20 mg — 30 comprimidos", units_sold: 205, sellable_balance: 154, avg_daily_sales: 6.8, coverage_days: 23, turnover: 1.3 },
  { product_id: pid(7), product_name: "Decongex Plus — 20 comprimidos", units_sold: 190, sellable_balance: 300, avg_daily_sales: 6.3, coverage_days: 48, turnover: 0.6 },
  { product_id: pid(8), product_name: "Prednisona 20 mg — 10 comprimidos", units_sold: 162, sellable_balance: 44, avg_daily_sales: 5.4, coverage_days: 8, turnover: 3.7 },
  { product_id: pid(9), product_name: "Clonazepam 2 mg — 30 comprimidos", units_sold: 0, sellable_balance: 28, avg_daily_sales: 0, coverage_days: null, turnover: null },
  { product_id: pid(10), product_name: "Glifage XR 500 mg — 30 comprimidos", units_sold: 47, sellable_balance: 12, avg_daily_sales: 1.6, coverage_days: 8, turnover: 3.9 },
];

// ------------------------------------------------------------------ Perdas
export const MOCK_LOSS_ROWS: LossRow[] = [
  { month: "2026-10-01", product_id: pid(11), product_name: "Dorflex — 36 comprimidos", type: "expiry", loss_reason_code: null, units: 18, value: 152.4 },
  { month: "2026-10-01", product_id: pid(12), product_name: "Soro fisiológico 0,9% — 500 mL", type: "loss", loss_reason_code: 2, units: 6, value: 41.7 },
  { month: "2026-10-01", product_id: pid(13), product_name: "Paracetamol 750 mg — 20 comprimidos", type: "loss", loss_reason_code: 5, units: 4, value: 28.9 },
  { month: "2026-11-01", product_id: pid(14), product_name: "Amoxicilina 500 mg — 21 cápsulas", type: "expiry", loss_reason_code: null, units: 12, value: 214.8 },
  { month: "2026-11-01", product_id: pid(15), product_name: "Ibuprofeno 600 mg — 20 comprimidos", type: "loss", loss_reason_code: 1, units: 3, value: 33.5 },
  { month: "2026-11-01", product_id: pid(16), product_name: "Álcool etílico 70% — 500 mL", type: "loss", loss_reason_code: 2, units: 5, value: 24.5 },
  { month: "2026-11-01", product_id: pid(17), product_name: "Cefalexina 500 mg — 12 cápsulas", type: "expiry", loss_reason_code: null, units: 9, value: 118.3 },
  { month: "2026-12-01", product_id: pid(18), product_name: "Loratadina 10 mg — 12 comprimidos", type: "expiry", loss_reason_code: null, units: 7, value: 47.6 },
  { month: "2026-12-01", product_id: pid(19), product_name: "Dexametasona creme 0,1% — 10 g", type: "loss", loss_reason_code: 8, units: 2, value: 36.2 },
  { month: "2026-12-01", product_id: pid(20), product_name: "Clonazepam 2 mg — 30 comprimidos", type: "loss", loss_reason_code: 4, units: 1, value: 18.9 },
];

// ------------------------------------------------------ Sugestão de compra
export const MOCK_PURCHASE_ROWS: PurchaseSuggestionRow[] = [
  { product_id: pid(1), product_name: "Losartana potássica 50 mg — 30 comprimidos", sellable_balance: 96, min_stock: 60, avg_daily_sales: 13.7, suggested_quantity: 380, last_unit_cost: 6.85, supplier_id: supplierId(1), supplier_name: "Distribuidora Salvador Medicamentos" },
  { product_id: pid(2), product_name: "Dipirona monoidratada 500 mg — 20 comprimidos", sellable_balance: 42, min_stock: 80, avg_daily_sales: 13.3, suggested_quantity: 420, last_unit_cost: 4.4, supplier_id: supplierId(2), supplier_name: "Drogal Distribuidora" },
  { product_id: pid(3), product_name: "Metformina 850 mg — 30 comprimidos", sellable_balance: 210, min_stock: 50, avg_daily_sales: 11.9, suggested_quantity: 180, last_unit_cost: 5.9, supplier_id: supplierId(1), supplier_name: "Distribuidora Salvador Medicamentos" },
  { product_id: pid(4), product_name: "Omeprazol 20 mg — 28 cápsulas", sellable_balance: 65, min_stock: 60, avg_daily_sales: 10.4, suggested_quantity: 300, last_unit_cost: 5.1, supplier_id: supplierId(3), supplier_name: "Panpharma Distribuição" },
  { product_id: pid(5), product_name: "Amoxicilina 500 mg — 21 cápsulas", sellable_balance: 130, min_stock: 40, avg_daily_sales: 8.3, suggested_quantity: 140, last_unit_cost: 12.3, supplier_id: supplierId(2), supplier_name: "Drogal Distribuidora" },
  { product_id: pid(6), product_name: "Sinvastatina 20 mg — 30 comprimidos", sellable_balance: 154, min_stock: 40, avg_daily_sales: 6.8, suggested_quantity: 80, last_unit_cost: 4.75, supplier_id: supplierId(4), supplier_name: "Santa Cruz Distribuidora" },
  { product_id: pid(7), product_name: "Decongex Plus — 20 comprimidos", sellable_balance: 300, min_stock: 30, avg_daily_sales: 6.3, suggested_quantity: 0, last_unit_cost: 7.2, supplier_id: supplierId(3), supplier_name: "Panpharma Distribuição" },
  { product_id: pid(8), product_name: "Prednisona 20 mg — 10 comprimidos", sellable_balance: 44, min_stock: 30, avg_daily_sales: 5.4, suggested_quantity: 150, last_unit_cost: 2.95, supplier_id: supplierId(5), supplier_name: "Profarma Distribuidora" },
  { product_id: pid(9), product_name: "Clonazepam 2 mg — 30 comprimidos", sellable_balance: 28, min_stock: 20, avg_daily_sales: 0, suggested_quantity: 20, last_unit_cost: 8.9, supplier_id: supplierId(1), supplier_name: "Distribuidora Salvador Medicamentos" },
  { product_id: pid(10), product_name: "Glifage XR 500 mg — 30 comprimidos", sellable_balance: 12, min_stock: 20, avg_daily_sales: 1.6, suggested_quantity: 70, last_unit_cost: 9.4, supplier_id: supplierId(4), supplier_name: "Santa Cruz Distribuidora" },
];

function fieldErrors(issues: { path: PropertyKey[]; message: string }[]): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of issues) (fields[issue.path.join(".")] ??= []).push(issue.message);
  return fields;
}

const clone = <T,>(rows: T[]): T[] => rows.map((row) => ({ ...row }));

export async function mockReportAbc(input: unknown): Promise<ActionResult<AbcRow[]>> {
  await delay();
  const parsed = reportAbcInput.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", "Período inválido. Confira as datas.", fieldErrors(parsed.error.issues));
  }
  return ok(clone(MOCK_ABC_ROWS));
}

export async function mockReportTurnover(input: unknown): Promise<ActionResult<TurnoverRow[]>> {
  await delay();
  const parsed = reportTurnoverInput.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", "Período inválido. Confira as datas.", fieldErrors(parsed.error.issues));
  }
  return ok(clone(MOCK_TURNOVER_ROWS));
}

export async function mockReportLosses(input: unknown): Promise<ActionResult<LossRow[]>> {
  await delay();
  const parsed = reportLossesInput.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", "Período inválido. Confira as datas.", fieldErrors(parsed.error.issues));
  }
  return ok(clone(MOCK_LOSS_ROWS));
}

export async function mockReportPurchaseSuggestion(input: unknown): Promise<ActionResult<PurchaseSuggestionRow[]>> {
  await delay();
  const parsed = reportPurchaseSuggestionInput.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", "Cobertura ou histórico inválido.", fieldErrors(parsed.error.issues));
  }
  return ok(clone(MOCK_PURCHASE_ROWS));
}
