import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

let db: PGlite;
let keeper: string, clerk: string, admin: string;
const P: Record<string, string> = {};

const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;

async function sell(product: string, lot: string, qty: number) {
  await asUser(db, clerk, () => db.query("select register_sale($1::jsonb)", [
    JSON.stringify([{ product_id: product, quantity: qty, allocations: [{ lot_id: lot, quantity: qty }] }]),
  ]));
}

beforeAll(async () => {
  db = await createTestDb();
  keeper = await createUser(db, "stock_keeper");
  clerk = await createUser(db, "clerk");
  admin = await createUser(db, "admin");
  for (const [k, price, min] of [["a", 100, 0], ["b", 10, 0], ["c", 1, 50]] as const) {
    P[k] = (await one<{ id: string }>("insert into products (name, sale_price, cost_price, min_stock) values ($1, $2, 1, $3) returning id", [`Prod ${k}`, price, min])).id;
  }
  const lots: Record<string, string> = {};
  for (const k of ["a", "b", "c"]) {
    lots[k] = await asUser(db, keeper, async () =>
      (await one<{ r: { lot: { id: string } } }>("select register_entry($1, $2, app_today() + 300, 100, 'NF') as r", [P[k], `L-${k}`])).r.lot.id);
  }
  await sell(P.a!, lots.a!, 8); // 800
  await sell(P.b!, lots.b!, 15); // 150
  await sell(P.c!, lots.c!, 50); // 50  → total 1000
  await asUser(db, keeper, () => db.query("select * from register_movements($1::jsonb)", [
    JSON.stringify([{ lot_id: lots.c, product_id: P.c, type: "loss", quantity: -5, reason: "avaria", loss_reason_code: null }]),
  ]));
});

const range = "app_today() - 1, app_today()";

describe("relatórios (ADR-021)", () => {
  it("curva ABC classifica por faturamento acumulado", async () => {
    const r = await asUser(db, admin, () => db.query<{ product_name: string; abc_class: string; revenue: string }>(`select * from report_abc(${range})`));
    expect(r.rows.map((x) => [x.product_name, x.abc_class, Number(x.revenue)])).toEqual([
      ["Prod a", "A", 800], ["Prod b", "B", 150], ["Prod c", "C", 50],
    ]);
  });

  it("giro e cobertura", async () => {
    const r = await asUser(db, admin, () => db.query<{ product_name: string; units_sold: number; sellable_balance: number }>(`select * from report_turnover(${range}) where product_name = 'Prod b'`));
    expect(r.rows[0]).toMatchObject({ units_sold: 15, sellable_balance: 85 });
  });

  it("perdas valorizadas pelo custo do lote", async () => {
    const r = await asUser(db, admin, () => db.query<{ units: number; value: string }>(`select * from report_losses(${range})`));
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.units).toBe(5);
  });

  it("sugestão de compra cobre mínimo + cobertura − saldo", async () => {
    const r = await asUser(db, admin, () => db.query<{ product_name: string; suggested_quantity: number }>("select * from report_purchase_suggestion(30, 90)"));
    const c = r.rows.find((x) => x.product_name === "Prod c")!;
    // saldo 45, mínimo 50, média 50/90 por dia × 30 ≈ 16,7 → ceil(50 + 16,67 − 45) = 22
    expect(c.suggested_quantity).toBe(22);
  });
});

describe("sugestão de compra: papel no banco", () => {
  it("balconista recebe erro de permissão também na RPC direta", async () => {
    await expect(asUser(db, clerk, () => db.query("select * from report_purchase_suggestion(30, 90)"))).rejects.toThrow(/não tem acesso/);
  });
});
