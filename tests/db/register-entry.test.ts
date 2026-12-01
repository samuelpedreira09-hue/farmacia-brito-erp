import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

let db: PGlite;
let keeper: string, clerk: string;
let productId: string;

type EntryResult = { lot: { id: string; lot_number: string }; movement: { quantity: number }; lot_created: boolean };

const entry = (user: string, args: { lot: string; expires: string; qty: number; mfg?: string | null }) =>
  asUser(db, user, async () => {
    const { rows } = await db.query<{ r: EntryResult }>(
      `select register_entry($1, $2, $3::date, $4, 'NF 123', $5::date) as r`,
      [productId, args.lot, args.expires, args.qty, args.mfg ?? null],
    );
    return rows[0]!.r;
  });

const count = async (sql: string, params: unknown[] = []) =>
  (await db.query<{ n: number }>(sql, params)).rows[0]!.n;

beforeAll(async () => {
  db = await createTestDb();
  keeper = await createUser(db, "stock_keeper");
  clerk = await createUser(db, "clerk");
  productId = (
    await db.query<{ id: string }>("insert into products (name) values ('Amoxicilina 500mg') returning id")
  ).rows[0]!.id;
}, 60_000);

describe("register_entry", () => {
  it("cria lote novo e lança entrada", async () => {
    const r = await entry(keeper, { lot: " ab123 ", expires: "2027-06-30", qty: 10, mfg: "2025-06-30" });
    expect(r.lot_created).toBe(true);
    expect(r.lot.lot_number).toBe("AB123"); // normalizado
    expect(r.movement.quantity).toBe(10);
  });

  it("reaproveita lote existente com mesma validade e soma ao saldo", async () => {
    const r = await entry(keeper, { lot: "AB123", expires: "2027-06-30", qty: 5 });
    expect(r.lot_created).toBe(false);
    const bal = await count("select balance as n from lot_balances where lot_id = $1", [r.lot.id]);
    expect(bal).toBe(15);
  });

  it("rejeita mesmo lote com validade diferente, sem gravar nada", async () => {
    const before = await count("select count(*)::int as n from stock_movements");
    await expect(entry(keeper, { lot: "AB123", expires: "2027-07-31", qty: 5 })).rejects.toThrow(/validade/);
    expect(await count("select count(*)::int as n from stock_movements")).toBe(before);
  });

  it("rejeita mesmo lote com fabricação diferente", async () => {
    await expect(entry(keeper, { lot: "AB123", expires: "2027-06-30", qty: 1, mfg: "2025-01-01" })).rejects.toThrow(
      /fabricação/,
    );
  });

  it("é atômico: falha no movimento não deixa lote nem auditoria órfãos", async () => {
    const lotsBefore = await count("select count(*)::int as n from lots");
    const auditBefore = await count("select count(*)::int as n from audit_log");
    // balconista não pode lançar entrada (RLS de lots/stock_movements)
    await expect(entry(clerk, { lot: "NOVO-1", expires: "2027-01-01", qty: 3 })).rejects.toThrow();
    expect(await count("select count(*)::int as n from lots")).toBe(lotsBefore);
    expect(await count("select count(*)::int as n from audit_log")).toBe(auditBefore);
  });

  it("rejeita quantidade zero ou negativa", async () => {
    await expect(entry(keeper, { lot: "Z1", expires: "2027-01-01", qty: 0 })).rejects.toThrow(/maior que zero/);
  });
});
