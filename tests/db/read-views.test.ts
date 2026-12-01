import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

let db: PGlite;
let keeper: string;

beforeAll(async () => {
  db = await createTestDb();
  keeper = await createUser(db, "stock_keeper", "Estoquista Teste");
  const p = await db.query<{ id: string }>(
    "insert into products (ean, name, location_aisle, location_shelf) values ('7891234567895', 'Dipirona', 'G01', 'P2') returning id",
  );
  await asUser(db, keeper, () =>
    db.query("select register_entry($1, 'l1', app_today() + 10, 5, 'NF 1')", [p.rows[0]!.id]),
  );
}, 60_000);

describe("views de leitura", () => {
  it("v_lot_rows traz produto, dias para vencer e localização", async () => {
    const { rows } = await asUser(db, keeper, () => db.query<Record<string, unknown>>("select * from v_lot_rows"));
    expect(rows[0]).toMatchObject({
      lot_number: "L1",
      balance: 5,
      expiry_status: "critical",
      product_name: "Dipirona",
      days_to_expiry: 10,
      location: "G01 / P2",
    });
    expect(String(rows[0]!.search_text)).toContain("dipirona");
  });

  it("v_movement_rows traz lote, produto e usuário", async () => {
    const { rows } = await asUser(db, keeper, () => db.query<Record<string, unknown>>("select * from v_movement_rows"));
    expect(rows[0]).toMatchObject({ lot_number: "L1", product_name: "Dipirona", user_name: "Estoquista Teste", type: "entry" });
  });
});
