import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

let db: PGlite;
let admin: string, pharmacist: string, clerk: string, keeper: string;
let productId: string, controlledId: string;

async function makeLot(product: string, lot: string, expiresSql: string, qty: number): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `insert into lots (product_id, lot_number, expires_on, created_by)
     values ($1, $2, ${expiresSql}, $3) returning id`,
    [product, lot, keeper],
  );
  const lotId = rows[0]!.id;
  if (qty > 0) {
    await db.query(
      `insert into stock_movements (lot_id, product_id, type, quantity, reason, user_id)
       values ($1, $2, 'entry', $3, 'NF teste', $4)`,
      [lotId, product, qty, keeper],
    );
  }
  return lotId;
}

const balance = async (lotId: string) =>
  (await db.query<{ balance: number }>("select balance from lot_balances where lot_id = $1", [lotId])).rows[0]!
    .balance;

beforeAll(async () => {
  db = await createTestDb();
  admin = await createUser(db, "admin");
  pharmacist = await createUser(db, "pharmacist");
  clerk = await createUser(db, "clerk");
  keeper = await createUser(db, "stock_keeper");
  productId = (
    await db.query<{ id: string }>(
      "insert into products (ean, name, sale_price) values ('7891234567895', 'Dipirona 500mg', 9.9) returning id",
    )
  ).rows[0]!.id;
  controlledId = (
    await db.query<{ id: string }>(
      `insert into products (ean, name, classification, controlled_list, sale_price)
       values ('7890000000017', 'Clonazepam 2mg', 'controlled', 'B1', 20) returning id`,
    )
  ).rows[0]!.id;
}, 60_000);

describe("schema: saldo por movimentações", () => {
  it("saldo = soma das movimentações", async () => {
    const lot = await makeLot(productId, "L-SUM", "app_today() + 200", 10);
    await asUser(db, clerk, () =>
      db.query(
        `insert into stock_movements (lot_id, product_id, type, quantity, reason, user_id)
         values ($1, $2, 'sale', -3, 'venda', $3)`,
        [lot, productId, clerk],
      ),
    );
    expect(await balance(lot)).toBe(7);
  });

  it("bloqueia saldo negativo", async () => {
    const lot = await makeLot(productId, "L-NEG", "app_today() + 200", 2);
    await expect(
      db.query(
        `insert into stock_movements (lot_id, product_id, type, quantity, reason, user_id)
         values ($1, $2, 'sale', -3, 'venda', $3)`,
        [lot, productId, clerk],
      ),
    ).rejects.toThrow(/Saldo insuficiente/);
  });

  it("bloqueia venda de lote vencido, mas permite lote vencendo hoje", async () => {
    const expired = await makeLot(productId, "L-EXP", "app_today() - 1", 5);
    const today = await makeLot(productId, "L-TODAY", "app_today()", 5);
    await expect(
      db.query(
        `insert into stock_movements (lot_id, product_id, type, quantity, reason, user_id)
         values ($1, $2, 'sale', -1, 'venda', $3)`,
        [expired, productId, clerk],
      ),
    ).rejects.toThrow(/vencido/);
    await db.query(
      `insert into stock_movements (lot_id, product_id, type, quantity, reason, user_id)
       values ($1, $2, 'sale', -1, 'venda', $3)`,
      [today, productId, clerk],
    );
    expect(await balance(today)).toBe(4);
    const status = await db.query<{ s: string }>("select expiry_status(app_today()) as s");
    expect(status.rows[0]!.s).toBe("critical");
  });

  it("movimentação é imutável; estorno exige quantidade oposta", async () => {
    const lot = await makeLot(productId, "L-REV", "app_today() + 100", 5);
    const sale = await db.query<{ id: number }>(
      `insert into stock_movements (lot_id, product_id, type, quantity, reason, user_id)
       values ($1, $2, 'sale', -2, 'venda', $3) returning id`,
      [lot, productId, clerk],
    );
    const saleId = sale.rows[0]!.id;
    await expect(db.query("update stock_movements set quantity = -1 where id = $1", [saleId])).rejects.toThrow(
      /imutável/,
    );
    await expect(db.query("delete from stock_movements where id = $1", [saleId])).rejects.toThrow(/imutável/);
    await expect(
      db.query(
        `insert into stock_movements (lot_id, product_id, type, quantity, reason, user_id, reverses_movement_id)
         values ($1, $2, 'sale', 1, 'estorno', $3, $4)`,
        [lot, productId, clerk, saleId],
      ),
    ).rejects.toThrow(/Estorno/);
    await db.query(
      `insert into stock_movements (lot_id, product_id, type, quantity, reason, user_id, reverses_movement_id)
       values ($1, $2, 'sale', 2, 'estorno', $3, $4)`,
      [lot, productId, clerk, saleId],
    );
    expect(await balance(lot)).toBe(5);
  });

  it("register_movements é atômico (tudo ou nada)", async () => {
    const a = await makeLot(productId, "L-ATOM-A", "app_today() + 30", 3);
    const b = await makeLot(productId, "L-ATOM-B", "app_today() + 60", 1);
    const payload = JSON.stringify([
      { lot_id: a, product_id: productId, type: "sale", quantity: -3, reason: "venda" },
      { lot_id: b, product_id: productId, type: "sale", quantity: -2, reason: "venda" },
    ]);
    await expect(
      asUser(db, clerk, () => db.query("select * from register_movements($1::jsonb)", [payload])),
    ).rejects.toThrow(/Saldo insuficiente/);
    expect(await balance(a)).toBe(3);
    expect(await balance(b)).toBe(1);
  });
});

describe("RLS e papéis", () => {
  it("balconista não lança entrada; estoquista não vende", async () => {
    const lot = await makeLot(productId, "L-RLS", "app_today() + 200", 5);
    await expect(
      asUser(db, clerk, () =>
        db.query(
          `insert into stock_movements (lot_id, product_id, type, quantity, reason, user_id)
           values ($1, $2, 'entry', 1, 'x', $3)`,
          [lot, productId, clerk],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      asUser(db, keeper, () =>
        db.query(
          `insert into stock_movements (lot_id, product_id, type, quantity, reason, user_id)
           values ($1, $2, 'sale', -1, 'x', $3)`,
          [lot, productId, keeper],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("ninguém registra movimento em nome de outro usuário", async () => {
    const lot = await makeLot(productId, "L-IMP", "app_today() + 200", 5);
    await expect(
      asUser(db, clerk, () =>
        db.query(
          `insert into stock_movements (lot_id, product_id, type, quantity, reason, user_id)
           values ($1, $2, 'sale', -1, 'x', $3)`,
          [lot, productId, admin],
        ),
      ),
    ).rejects.toThrow();
  });

  it("ajuste de controlado só pelo farmacêutico RT", async () => {
    const lot = await makeLot(controlledId, "C-ADJ", "app_today() + 200", 10);
    await expect(
      asUser(db, keeper, () =>
        db.query(
          `insert into stock_movements (lot_id, product_id, type, quantity, reason, user_id)
           values ($1, $2, 'adjustment', -1, 'quebra', $3)`,
          [lot, controlledId, keeper],
        ),
      ),
    ).rejects.toThrow(/farmacêutico RT/);
    await asUser(db, pharmacist, () =>
      db.query(
        `insert into stock_movements (lot_id, product_id, type, quantity, reason, user_id)
         values ($1, $2, 'adjustment', -1, 'quebra', $3)`,
        [lot, controlledId, pharmacist],
      ),
    );
    expect(await balance(lot)).toBe(9);
  });

  it("só farmacêutico RT finaliza dispensação", async () => {
    const presc = await db.query<{ id: string }>(
      `insert into prescriptions (kind, prescriber_name, prescriber_council, prescriber_number, prescriber_uf,
         patient_name, prescribed_on, created_by)
       values ('notification_b', 'Dra. Ana', 'CRM', '1234', 'BA', 'João', app_today(), $1) returning id`,
      [clerk],
    );
    const disp = await db.query<{ id: string }>(
      "insert into dispensations (prescription_id, created_by) values ($1, $2) returning id",
      [presc.rows[0]!.id, clerk],
    );
    const id = disp.rows[0]!.id;
    await expect(
      asUser(db, clerk, () => db.query("update dispensations set status = 'finalized' where id = $1", [id])),
    ).rejects.toThrow(/farmacêutico RT/);
    await asUser(db, pharmacist, () =>
      db.query("update dispensations set status = 'finalized' where id = $1", [id]),
    );
    const row = await db.query<{ finalized_by: string }>("select finalized_by from dispensations where id = $1", [id]);
    expect(row.rows[0]!.finalized_by).toBe(pharmacist);
  });

  it("preço só gerente altera; ninguém se autopromove", async () => {
    await expect(
      asUser(db, keeper, () => db.query("update products set sale_price = 1 where id = $1", [productId])),
    ).rejects.toThrow(/preços/);
    await asUser(db, admin, () => db.query("update products set sale_price = 10.5 where id = $1", [productId]));
    await expect(
      asUser(db, clerk, () => db.query("update profiles set role = 'admin' where id = $1", [clerk])),
    ).rejects.toThrow(/perfis/);
  });

  it("auditoria registra e é imutável; só admin lê", async () => {
    const { rows } = await db.query<{ n: number }>(
      "select count(*)::int as n from audit_log where table_name = 'products' and action = 'UPDATE'",
    );
    expect(rows[0]!.n).toBeGreaterThan(0);
    await expect(db.query("delete from audit_log")).rejects.toThrow(/imutável/);
    const asClerk = await asUser(db, clerk, () => db.query<{ n: number }>("select count(*)::int as n from audit_log"));
    expect(asClerk.rows[0]!.n).toBe(0);
  });
});
