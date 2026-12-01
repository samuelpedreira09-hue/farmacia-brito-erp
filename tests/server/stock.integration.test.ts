import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { planFefo } from "../../src/server/stock/fefo";
import { asUser, createTestDb, createUser } from "../db/harness";

describe("Movimentações em PGlite", () => {
  let db: PGlite;
  let user: string;
  let product: string;
  let today: string;
  let expiresToday: string;
  let nextLot: string;
  let expired: string;

  function move(lot_id: string, type: string, quantity: number, reverses_movement_id?: number) {
    return { lot_id, product_id: product, type, quantity, reverses_movement_id, reason: "Teste de estoque" };
  }

  function register(...movements: ReturnType<typeof move>[]) {
    return asUser(db, user, async () => (await db.query<{ id: number; lot_id: string; quantity: number }>(
      "select id, lot_id, quantity from public.register_movements($1::jsonb)", [JSON.stringify(movements)],
    )).rows);
  }

  async function balance(lotId: string) {
    const result = await db.query<{ balance: number }>("select balance from public.lot_balances where lot_id = $1", [lotId]);
    return result.rows[0]?.balance;
  }

  beforeAll(async () => {
    db = await createTestDb();
    user = await createUser(db, "admin");
    product = (await db.query<{ id: string }>("insert into public.products (name) values ('Produto FEFO') returning id")).rows[0].id;
    today = (await db.query<{ today: string }>("select public.app_today()::text as today")).rows[0].today;
    async function addLot(number: string, offset: number) {
      return (await db.query<{ id: string }>(
        "insert into public.lots (product_id, lot_number, expires_on, created_by) values ($1, $2, public.app_today() + $3::integer, $4) returning id",
        [product, number, offset, user],
      )).rows[0].id;
    }
    expiresToday = await addLot("A", 0);
    nextLot = await addLot("B", 1);
    expired = await addLot("C", -1);
    await register(move(expiresToday, "entry", 2), move(nextLot, "entry", 6), move(expired, "entry", 8));
  }, 30_000);

  afterAll(async () => { await db?.close(); });

  it("bloqueia venda direta de lote vencido", async () => {
    await expect(register(move(expired, "sale", -1))).rejects.toMatchObject({ code: "P0002" });
    expect(await balance(expired)).toBe(8);
  });

  it("reverte todo o lote de movimentações quando uma saída deixaria saldo negativo", async () => {
    const before = await db.query("select count(*) from public.stock_movements");
    await expect(register(move(expiresToday, "sale", -1), move(nextLot, "sale", -7)))
      .rejects.toMatchObject({ code: "P0004" });
    expect(await db.query("select count(*) from public.stock_movements")).toMatchObject({ rows: before.rows });
    expect(await balance(expiresToday)).toBe(2);
    expect(await balance(nextLot)).toBe(6);
  });

  it("consome mais de um lote em FEFO e repõe o saldo por estorno", async () => {
    const { rows } = await db.query<Parameters<typeof planFefo>[0][number]>(
      "select l.id, l.created_at::text, b.expires_on::text, b.lot_number, b.balance from public.lot_balances b join public.lots l on l.id = b.lot_id",
    );
    const plan = planFefo(rows, 5, today);
    expect(plan.shortfall).toBe(0);
    const sale = await register(...plan.allocations.map((lot) => move(lot.lot_id, "sale", -lot.quantity)));
    expect(sale.map(({ lot_id, quantity }) => [lot_id, quantity])).toEqual([[expiresToday, -2], [nextLot, -3]]);
    const [reversal] = await register(...sale.map((movement) => move(movement.lot_id, "sale", -movement.quantity, movement.id)));
    expect(await balance(expiresToday)).toBe(2);
    expect(await balance(nextLot)).toBe(6);
    await expect(register(move(reversal.lot_id, "sale", -reversal.quantity, reversal.id)))
      .rejects.toMatchObject({ code: "P0001" });
  });
});
