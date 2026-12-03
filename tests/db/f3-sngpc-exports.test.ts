import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

let db: PGlite;
let keeper: string, clerk: string, rt: string;

const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;

beforeAll(async () => {
  db = await createTestDb();
  keeper = await createUser(db, "stock_keeper");
  clerk = await createUser(db, "clerk");
  rt = await createUser(db, "pharmacist");
  await db.query("insert into suppliers (cnpj, legal_name) values ('11222333000181', 'Dist')");
  const p = (await one<{ id: string }>(
    "insert into products (name, classification, controlled_list, anvisa_registry, sale_price) values ('Rivotril', 'controlled', 'B1', '1000000000001', 20) returning id",
  )).id;
  const sup = (await one<{ id: string }>("select id from suppliers limit 1")).id;
  const lot = await asUser(db, keeper, async () =>
    (await one<{ r: { lot: { id: string } } }>("select register_entry($1, 'RV1', app_today() + 300, 10, 'NF', null, 5, $2, '777') as r", [p, sup])).r.lot.id);
  const { r } = await asUser(db, clerk, () =>
    one<{ r: { dispensation: { id: string } } }>("select create_dispensation($1::jsonb, $2::jsonb) as r", [
      JSON.stringify({
        kind: "notification_b", prescriber_name: "Dra. Ana", prescriber_council: "CRM", prescriber_number: "123", prescriber_uf: "BA",
        patient_name: "João", patient_document: "52998224725", notification_number: "B1", prescribed_on: new Date().toISOString().slice(0, 10),
        buyer_name: "Maria", buyer_document: "123", buyer_document_type: "rg", buyer_document_issuer: "SSP", buyer_document_uf: "BA",
      }),
      JSON.stringify([{ product_id: p, quantity: 2, allocations: [{ lot_id: lot, quantity: 2 }] }]),
    ]));
  await asUser(db, rt, () => db.query("select finalize_dispensation($1)", [r.dispensation.id]));
});

describe("exportação SNGPC (ADR-023)", () => {
  it("v_sngpc_movements traz entrada com NF/fornecedor e venda com receita e comprador", async () => {
    const { rows } = await asUser(db, rt, () =>
      db.query<{ type: string; quantity: number; supplier_cnpj: string | null; invoice_number: string | null; buyer_document_type: string | null; sngpc_unit: string }>(
        "select type, quantity, supplier_cnpj, invoice_number, buyer_document_type, sngpc_unit from v_sngpc_movements order by movement_id"),
    );
    expect(rows).toEqual([
      expect.objectContaining({ type: "entry", quantity: 10, supplier_cnpj: "11222333000181", invoice_number: "777", sngpc_unit: "box" }),
      expect.objectContaining({ type: "sale", quantity: 2, buyer_document_type: "rg" }),
    ]);
  });

  it("só gerente/RT registram e leem exportações", async () => {
    await asUser(db, rt, () => db.query(
      "insert into sngpc_exports (kind, period_from, period_to, filename, xml, movements) values ('movement', app_today(), app_today(), 'm.xml', '<x/>', 2)"));
    const asClerk = await asUser(db, clerk, () => one<{ n: number }>("select count(*)::int as n from sngpc_exports"));
    expect(asClerk.n).toBe(0);
    await expect(asUser(db, clerk, () => db.query(
      "insert into sngpc_exports (kind, period_from, period_to, filename, xml) values ('movement', app_today(), app_today(), 'm.xml', '<x/>')"))).rejects.toThrow();
  });
});

describe("data da NF na entrada manual (0900)", () => {
  it("a view usa invoice_date quando não há NF-e importada", async () => {
    const p = (await one<{ id: string }>(
      "insert into products (name, classification, controlled_list, anvisa_registry) values ('Lexotan', 'controlled', 'B1', '1000000000002') returning id",
    )).id;
    await asUser(db, keeper, () =>
      db.query("select register_entry(p_product_id => $1, p_lot_number => 'LX1', p_expires_on => app_today() + 300, p_quantity => 4, p_reason => 'NF manual', p_unit_cost => 7, p_invoice_number => '555', p_invoice_date => '2026-11-20')", [p]));
    const r = await asUser(db, rt, () => one<{ invoice_number: string; d: string }>(
      "select invoice_number, invoice_issued_on::text as d from v_sngpc_movements where product_id = $1", [p]));
    expect(r).toMatchObject({ invoice_number: "555" });
    expect(r.d).toBe("2026-11-20"); // sem deslocamento de fuso
  });
});

describe("escopo de v_sngpc_movements (ADR-026)", () => {
  it("balconista não lê a escrituração", async () => {
    const r = await asUser(db, clerk, () => one<{ n: number }>("select count(*)::int as n from v_sngpc_movements"));
    expect(r.n).toBe(0);
  });
});
