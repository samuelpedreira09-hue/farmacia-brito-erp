import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

let db: PGlite;
let keeper: string, clerk: string;

const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;

beforeAll(async () => {
  db = await createTestDb();
  keeper = await createUser(db, "stock_keeper");
  clerk = await createUser(db, "clerk");
}, 120_000);

describe("NF-e com unidade de embalagem (ADR-018)", () => {
  it("entra quantidade × fator e custo ÷ fator; a conferência pode corrigir o fator", async () => {
    const product = (await one<{ id: string }>("insert into products (name) values ('Soro Fisiológico 500mL') returning id")).id;
    const { r } = await asUser(db, keeper, () =>
      one<{ r: { items: { id: string; units_per_package: number }[]; import: { id: string } } }>(
        "select create_nfe_draft($1::jsonb, $2::jsonb) as r",
        [
          JSON.stringify({ access_key: "5".repeat(44), number: "77", series: "1", issued_at: "2026-11-28T10:00:00-03:00",
            supplier_cnpj: "11222333000181", parsed: { emit: { legal_name: "Dist Y" } } }),
          JSON.stringify([
            { item_number: 1, description: "SORO CX C/ 12", quantity: 2, unit_cost: 60, units_per_package: 12, lot_number: "S1", expires_on: "2028-01-01" },
            { item_number: 2, description: "SORO CX C/ 12 (outro lote)", quantity: 1, unit_cost: 60, units_per_package: 1, lot_number: "S2", expires_on: "2028-02-01" },
          ]),
        ],
      ),
    );
    expect(r.items[0]!.units_per_package).toBe(12);
    const [i1, i2] = r.items;
    await asUser(db, keeper, () =>
      db.query("select confirm_nfe_import($1, $2::jsonb)", [r.import.id, JSON.stringify([
        { item_id: i1!.id, product_id: product, lot_number: "S1", expires_on: "2028-01-01" },
        { item_id: i2!.id, product_id: product, lot_number: "S2", expires_on: "2028-02-01", units_per_package: 12 }, // corrigido na conferência
      ])]),
    );
    const lots = await db.query<{ lot_number: string; balance: number; unit_cost: string }>(
      "select b.lot_number, b.balance, l.unit_cost from lot_balances b join lots l on l.id = b.lot_id where b.product_id = $1 order by 1",
      [product],
    );
    expect(lots.rows.map((x) => [x.lot_number, x.balance, Number(x.unit_cost)])).toEqual([
      ["S1", 24, 5],
      ["S2", 12, 5],
    ]);
  });

  it("fator fora de 1..10000 é recusado", async () => {
    const { r } = await asUser(db, keeper, () =>
      one<{ r: { items: { id: string }[]; import: { id: string } } }>("select create_nfe_draft($1::jsonb, $2::jsonb) as r", [
        JSON.stringify({ access_key: "6".repeat(44), number: "78", series: "1", issued_at: "2026-11-28T10:00:00-03:00", supplier_cnpj: "11222333000181" }),
        JSON.stringify([{ item_number: 1, description: "X", quantity: 1, unit_cost: 1 }]),
      ]),
    );
    const p = (await one<{ id: string }>("insert into products (name) values ('X') returning id")).id;
    await expect(
      asUser(db, keeper, () => db.query("select confirm_nfe_import($1, $2::jsonb)", [r.import.id, JSON.stringify([
        { item_id: r.items[0]!.id, product_id: p, lot_number: "X1", expires_on: "2028-01-01", units_per_package: 0 },
      ])])),
    ).rejects.toThrow(/unidades por embalagem/);
  });
});

describe("GLP-1 no Balcão (ADR-018)", () => {
  it("é bloqueado: exige receita", async () => {
    const p = (await one<{ id: string }>(
      "insert into products (name, classification, sale_price) values ('Ozempic 1mg', 'glp1', 900) returning id",
    )).id;
    const lot = await asUser(db, keeper, async () =>
      (await one<{ r: { lot: { id: string } } }>("select register_entry($1, 'G1', app_today() + 200, 3, 'NF') as r", [p])).r.lot.id,
    );
    await expect(
      asUser(db, clerk, () => db.query("select register_sale($1::jsonb)", [JSON.stringify([
        { product_id: p, quantity: 1, allocations: [{ lot_id: lot, quantity: 1 }] },
      ])])),
    ).rejects.toThrow(/exige receita/);
  });
});

describe("NF-e de controlado entra na embalagem (ADR-020)", () => {
  it("fator sugerido/corrigido é ignorado: entra quantidade da nota", async () => {
    const p = (await one<{ id: string }>(
      "insert into products (name, classification, controlled_list) values ('Rivotril 2mg', 'controlled', 'B1') returning id",
    )).id;
    const { r } = await asUser(db, keeper, () =>
      one<{ r: { items: { id: string }[]; import: { id: string } } }>("select create_nfe_draft($1::jsonb, $2::jsonb) as r", [
        JSON.stringify({ access_key: "7".repeat(44), number: "90", series: "1", issued_at: "2026-11-28T10:00:00-03:00", supplier_cnpj: "11222333000181" }),
        JSON.stringify([{ item_number: 1, description: "RIVOTRIL CX", quantity: 3, unit_cost: 30, units_per_package: 30 }]),
      ]),
    );
    await asUser(db, keeper, () => db.query("select confirm_nfe_import($1, $2::jsonb)", [r.import.id, JSON.stringify([
      { item_id: r.items[0]!.id, product_id: p, lot_number: "RV1", expires_on: "2028-01-01", units_per_package: 30 },
    ])]));
    const b = await one<{ balance: number; unit_cost: string }>(
      "select b.balance, l.unit_cost from lot_balances b join lots l on l.id = b.lot_id where b.product_id = $1", [p]);
    expect(b.balance).toBe(3);
    expect(Number(b.unit_cost)).toBe(30);
  });
});
