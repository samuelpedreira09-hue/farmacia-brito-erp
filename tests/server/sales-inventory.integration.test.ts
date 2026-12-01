import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LotRow, RegisterSaleOutput } from "@/lib/contracts";
import { planSaleLines, type SaleLot } from "@/server/sales/plan";
import { buildInventoryLines } from "@/server/inventory/detail";
import { unwrap } from "@/server/actions/run-action";
import { asUser, createTestDb, createUser } from "../db/harness";

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

describe("Vendas e inventário da F2 em PGlite", () => {
  let db: PGlite;
  let keeper: string;
  let clerk: string;
  let product: string;
  let today: string;
  let firstLot: string;

  beforeAll(async () => {
    db = await createTestDb();
    keeper = await createUser(db, "stock_keeper");
    clerk = await createUser(db, "clerk");
    product = (await db.query<{ id: string }>(
      "insert into public.products(name,sale_price) values ('Dipirona teste', 10) returning id",
    )).rows[0].id;
    today = (await db.query<{ day: string }>("select public.app_today()::text as day")).rows[0].day;
    await asUser(db, keeper, async () => {
      const { rows } = await db.query<{ entry: { lot: { id: string } } }>(
        "select public.register_entry($1,'A',public.app_today(),3,'Entrada teste') as entry", [product],
      );
      firstLot = rows[0].entry.lot.id;
      await db.query("select public.register_entry($1,'B',public.app_today()+1,5,'Entrada teste')", [product]);
    });
  });

  afterAll(async () => { await db?.close(); });

  async function lotRows() {
    return (await db.query<SaleLot>(
      `select l.id, l.product_id, l.lot_number, l.created_at::text, l.expires_on::text, b.balance
       from public.lots l join public.lot_balances b on b.lot_id = l.id`,
    )).rows;
  }

  const catalog = () => [{ id: product, name: "Dipirona teste", active: true, classification: "free" as const }];
  const demand = (quantity: number) => [{ product_id: product, quantity }];

  async function registerSale(lines: ReturnType<typeof planSaleLines>) {
    return (await asUser(db, clerk, () => db.query<{ result: RegisterSaleOutput }>(
      "select public.register_sale($1::jsonb) as result", [JSON.stringify(lines)],
    ))).rows[0].result;
  }

  it("planeja demanda duplicada em múltiplos lotes e o cancelamento repõe o saldo", async () => {
    const lots = await lotRows();
    const plan = planSaleLines([...demand(2), ...demand(3)], catalog(), lots, today);
    expect(plan).toHaveLength(1);
    const sale = await registerSale(plan);
    expect(sale.sale.total_amount).toBe(50);
    expect(sale.movements.map(({ quantity }) => quantity)).toEqual([-3, -2]);
    await asUser(db, clerk, () => db.query("select public.cancel_sale($1, 'Cancelamento de teste')", [sale.sale.id]));
    expect((await lotRows()).map(({ balance }) => balance).sort()).toEqual([3, 5]);
  });

  it.each(["controlled", "antimicrobial", "glp1"] as const)("impede venda acima do saldo ou de produto %s", async (classification) => {
    const lots = await lotRows();
    expect(() => planSaleLines(demand(9), catalog(), lots, today))
      .toThrow(expect.objectContaining({ code: "INSUFFICIENT_STOCK", message: expect.stringContaining("Dipirona teste") }));
    const restricted = catalog().map((row) => ({ ...row, classification }));
    expect(() => planSaleLines(demand(1), restricted, lots, today))
      .toThrow(expect.objectContaining({ code: "RT_REQUIRED" }));
  });

  it("preserva BUSINESS_RULE ao cancelar em outro dia da Bahia", async () => {
    const sale = await registerSale(planSaleLines(demand(1), catalog(), await lotRows(), today));
    await db.query("update public.sales set completed_at = now() - interval '1 day' where id = $1", [sale.sale.id]);
    const result = await asUser(db, clerk, () => db.query(
      "select public.cancel_sale($1, 'Cancelamento de teste')", [sale.sale.id],
    )).then(() => null, (error: { code: string; message: string }) => error);
    expect(result).toMatchObject({ code: "P0001" });
    await expect(unwrap({ data: null, error: result })).rejects.toMatchObject({ code: "BUSINESS_RULE" });
  });

  it("mostra lote contado e lote pendente e usa a recontagem no fechamento", async () => {
    const { rows: [count] } = await asUser(db, keeper, () => db.query<{ id: string }>(
      "insert into public.inventory_counts(description) values ('Contagem teste') returning id",
    ));
    const { rows: [record] } = await asUser(db, keeper, async () => {
      await db.query("select public.record_inventory_count($1,$2,4)", [count.id, firstLot]);
      return db.query<{ lot_id: string; counted: number }>(
        "select lot_id,counted from public.record_inventory_count($1,$2,6)", [count.id, firstLot],
      );
    });
    const { rows } = await db.query<LotRow>(
      "select lot_id,product_id,product_name,lot_number,expires_on::text,balance from public.v_lot_rows",
    );
    const lines = buildInventoryLines(rows, [record]);
    expect(lines).toMatchObject([
      { lot_number: "A", counted: 6, difference: 6 - rows.find((row) => row.lot_id === firstLot)!.balance },
      { lot_number: "B", counted: null, difference: null },
    ]);
    const closed = await asUser(db, keeper, () => db.query("select type, quantity from public.close_inventory($1)", [count.id]));
    expect(closed.rows).toEqual([{ type: "inventory", quantity: lines[0].difference }]);
    expect((await lotRows()).find(({ id }) => id === firstLot)?.balance).toBe(6);
  });
});
