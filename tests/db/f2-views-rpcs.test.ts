import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

let db: PGlite;
let keeper: string, clerk: string, clerk2: string, admin: string;
let product: string;

const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;

beforeAll(async () => {
  db = await createTestDb();
  keeper = await createUser(db, "stock_keeper");
  clerk = await createUser(db, "clerk");
  clerk2 = await createUser(db, "clerk", "clerk2");
  admin = await createUser(db, "admin");
  const m = await one<{ id: string }>("insert into manufacturers (name) values ('Medley') returning id");
  product = (
    await one<{ id: string }>(
      "insert into products (ean, name, active_ingredient, manufacturer_id, sale_price, min_stock) values ('7891234567895', 'Ácido Fólico 5mg', 'Ácido fólico', $1, 10, 5) returning id",
      [m.id],
    )
  ).id;
  await asUser(db, keeper, () => db.query("select register_entry($1, 'L1', app_today() + 100, 3, 'NF')", [product]));
}, 60_000);

describe("v_product_rows", () => {
  it("traz estoque, fabricante, below_min e search_text sem acento", async () => {
    const r = await asUser(db, clerk, () => one<Record<string, unknown>>("select * from v_product_rows where id = $1", [product]));
    expect(r).toMatchObject({ manufacturer_name: "Medley", sellable_balance: 3, below_min: true });
    expect(r.search_text).toContain("acido folico");
  });
});

describe("create_nfe_draft", () => {
  it("cria cabeçalho e itens; resolve fornecedor existente pelo CNPJ", async () => {
    await db.query("insert into suppliers (cnpj, legal_name) values ('11222333000181', 'Dist X')");
    const { r } = await asUser(db, keeper, () =>
      one<{ r: { import: { supplier_id: string | null; status: string }; items: { item_number: number }[] } }>(
        "select create_nfe_draft($1::jsonb, $2::jsonb) as r",
        [
          JSON.stringify({ access_key: "3".repeat(44), number: "10", series: "1", issued_at: "2026-11-28T10:00:00-03:00",
            supplier_cnpj: "11222333000181", total_amount: 50, parsed: { emit: { legal_name: "Dist X" } } }),
          JSON.stringify([
            { item_number: 1, description: "ITEM A", quantity: 6, unit_cost: 2.5, lot_number: "A1", expires_on: "2028-01-01" },
            { item_number: 2, description: "ITEM A", quantity: 4, unit_cost: 2.5, lot_number: "A2", expires_on: "2028-02-01" },
          ]),
        ],
      ),
    );
    expect(r.import.status).toBe("draft");
    expect(r.import.supplier_id).not.toBeNull();
    expect(r.items.map((i) => i.item_number)).toEqual([1, 2]);
  });

  it("NF-e sem itens é rejeitada e nada é gravado", async () => {
    await expect(
      asUser(db, keeper, () => db.query("select create_nfe_draft($1::jsonb, '[]'::jsonb)", [
        JSON.stringify({ access_key: "4".repeat(44), number: "11", series: "1", issued_at: "2026-11-28T10:00:00-03:00", supplier_cnpj: "11222333000181" }),
      ])),
    ).rejects.toThrow(/sem itens/);
    const n = await one<{ n: number }>("select count(*)::int as n from nfe_imports where access_key = $1", ["4".repeat(44)]);
    expect(n.n).toBe(0);
  });
});

describe("cancel_sale", () => {
  async function sale(user: string, qty: number) {
    const lot = await one<{ id: string }>("select id from lots where product_id = $1", [product]);
    const { r } = await asUser(db, user, () =>
      one<{ r: { sale: { id: string } } }>("select register_sale($1::jsonb) as r", [
        JSON.stringify([{ product_id: product, quantity: qty, allocations: [{ lot_id: lot.id, quantity: qty }] }]),
      ]),
    );
    return r.sale.id;
  }
  const bal = async () => (await one<{ b: number }>("select sellable_balance as b from product_stock where product_id = $1", [product])).b;

  it("vendedor cancela no mesmo dia: estorna e saldo volta", async () => {
    const before = await bal();
    const id = await sale(clerk, 2);
    expect(await bal()).toBe(before - 2);
    const { r } = await asUser(db, clerk, () =>
      one<{ r: { sale: { status: string }; reversals: unknown[] } }>("select cancel_sale($1, 'cliente desistiu') as r", [id]),
    );
    expect(r.sale.status).toBe("cancelled");
    expect(r.reversals).toHaveLength(1);
    expect(await bal()).toBe(before);
    await expect(asUser(db, clerk, () => db.query("select cancel_sale($1, 'de novo')", [id]))).rejects.toThrow(/concluída/);
  });

  it("outro balconista não cancela; gerente cancela", async () => {
    const id = await sale(clerk, 1);
    await expect(asUser(db, clerk2, () => db.query("select cancel_sale($1, 'teste')", [id]))).rejects.toThrow();
    await asUser(db, admin, () => db.query("select cancel_sale($1, 'erro de digitação')", [id]));
  });

  it("venda de outro dia é recusada", async () => {
    const id = await sale(clerk, 1);
    await db.query("update sales set completed_at = now() - interval '2 days' where id = $1", [id]);
    await expect(asUser(db, clerk, () => db.query("select cancel_sale($1, 'tarde demais')", [id]))).rejects.toThrow(/outro dia/);
  });
});
