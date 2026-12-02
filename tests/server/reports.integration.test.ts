import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { reportAbc, reportLosses, reportPurchaseSuggestion, reportTurnover } from "@/server/actions/reports";
import { asUser, createTestDb, createUser, type Role } from "../db/harness";

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

let db: PGlite;
let today: string;
let yesterday: string;
let admin: string;
let clerk: string;

beforeAll(async () => {
  db = await createTestDb();
  admin = await createUser(db, "admin");
  clerk = await createUser(db, "clerk");
  const { rows: [dates] } = await db.query<{ today: string; yesterday: string }>(
    "select app_today()::text as today, (app_today() - 1)::text as yesterday",
  );
  ({ today, yesterday } = dates);

  for (const [name, price, quantity, minStock] of [["A", 100, 8, 0], ["B", 10, 15, 0], ["C", 1, 50, 50]] as const) {
    const { rows: [product] } = await db.query<{ id: string }>(
      "insert into products (name, sale_price, cost_price, min_stock) values ($1, $2, 1, $3) returning id", [name, price, minStock],
    );
    await asUser(db, admin, async () => {
      const { rows: [entry] } = await db.query<{ result: { lot: { id: string } } }>(
        "select register_entry($1, 'L1', app_today() + 30, 100, 'Entrada de teste') as result", [product.id],
      );
      const lotId = entry.result.lot.id;
      await db.query("select register_sale($1::jsonb)", [
        JSON.stringify([{ product_id: product.id, quantity, allocations: [{ lot_id: lotId, quantity }] }]),
      ]);
      if (name === "C") {
        await db.query("select register_movements($1::jsonb)", [
          JSON.stringify([{ product_id: product.id, lot_id: lotId, type: "loss", quantity: -5, reason: "Avaria de teste" }]),
        ]);
      }
    });
  }
});

afterAll(async () => { await db?.close(); });

function useClient(user: string, role: Role) {
  const rpc = vi.fn((name: string, args: Record<string, unknown> = {}) => {
    if (name === "current_app_role") return Promise.resolve({ data: role, error: null });
    const statements: Record<string, string> = {
      report_abc: "select * from report_abc($1::date, $2::date)",
      report_turnover: "select * from report_turnover($1::date, $2::date)",
      report_losses: "select * from report_losses($1::date, $2::date)",
      report_purchase_suggestion: "select * from report_purchase_suggestion($1::int, $2::int)",
    };
    const parameters = name === "report_purchase_suggestion"
      ? [args.p_cover_days, args.p_history_days]
      : [args.p_from, args.p_to];
    return {
      range: async (start: number, end: number) => {
        try {
          const { rows } = await asUser(db, user, () => db.query(
            `${statements[name]} limit $3 offset $4`, [...parameters, end - start + 1, start],
          ));
          return { data: rows, error: null };
        } catch (error) {
          return { data: null, error };
        }
      },
    };
  });
  vi.mocked(createSupabaseServerClient).mockResolvedValue({
    rpc, auth: { getUser: async () => ({ data: { user: { id: user } }, error: null }) },
  } as never);
  return rpc;
}

it("retorna a curva ABC de três produtos com valores e participações numéricos", async () => {
  useClient(admin, "admin");
  expect(await reportAbc({ from: today, to: today })).toMatchObject({
    ok: true,
    data: [
      { product_name: "A", abc_class: "A", units: 8, revenue: 800, share: 0.8, cumulative_share: 0.8 },
      { product_name: "B", abc_class: "B", units: 15, revenue: 150, share: 0.15, cumulative_share: 0.95 },
      { product_name: "C", abc_class: "C", units: 50, revenue: 50, share: 0.05, cumulative_share: 1 },
    ],
  });
});

it("rejeita período invertido sem chamar o banco", async () => {
  const rpc = useClient(admin, "admin");
  expect(await reportAbc({ from: today, to: yesterday })).toMatchObject({
    ok: false, error: { code: "VALIDATION" },
  });
  expect(rpc).not.toHaveBeenCalled();
});

it("normaliza giro e cobertura e preserva cobertura nula sem vendas no período", async () => {
  useClient(admin, "admin");
  expect(await reportTurnover({ from: today, to: today })).toMatchObject({
    ok: true, data: expect.arrayContaining([
      expect.objectContaining({ product_name: "B", sellable_balance: 85, avg_daily_sales: 15, coverage_days: 5.7, turnover: 0.1765 }),
    ]),
  });
  expect(await reportTurnover({ from: yesterday, to: yesterday })).toMatchObject({
    ok: true, data: expect.arrayContaining([
      expect.objectContaining({ product_name: "B", avg_daily_sales: 0, coverage_days: null, turnover: 0 }),
    ]),
  });
});

it("retorna a perda valorizada em número e preserva o código de motivo nulo", async () => {
  useClient(admin, "admin");
  expect(await reportLosses({ from: today, to: today })).toMatchObject({
    ok: true, data: [{ product_name: "C", type: "loss", units: 5, value: 5, loss_reason_code: null }],
  });
});

it("aplica os padrões da sugestão e bloqueia o balconista antes da RPC de relatório", async () => {
  const asAdmin = useClient(admin, "admin");
  expect(await reportPurchaseSuggestion({})).toMatchObject({
    ok: true, data: [{ product_name: "C", suggested_quantity: 22, avg_daily_sales: 0.5556, last_unit_cost: null }],
  });
  expect(asAdmin).toHaveBeenCalledWith("report_purchase_suggestion", { p_cover_days: 30, p_history_days: 90 });

  const asClerk = useClient(clerk, "clerk");
  expect(await reportPurchaseSuggestion({})).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  expect(asClerk.mock.calls).toEqual([["current_app_role"]]);
});
