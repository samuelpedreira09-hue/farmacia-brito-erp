import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

// F4 — guardas de integridade (ADR-026, migração 20261204000100)
let db: PGlite;
let admin: string, clerk: string, keeper: string, rt: string, product: string, lot: string;
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;

beforeAll(async () => {
  db = await createTestDb();
  admin = await createUser(db, "admin");
  clerk = await createUser(db, "clerk");
  keeper = await createUser(db, "stock_keeper");
  rt = await createUser(db, "pharmacist");
  product = (await one<{ id: string }>("insert into products (name, sale_price) values ('Dipirona', 5) returning id")).id;
  lot = await asUser(db, keeper, async () =>
    (await one<{ r: { lot: { id: string } } }>("select register_entry($1, 'D1', app_today() + 300, 10, 'NF') as r", [product])).r.lot.id);
});

describe("escrita direta bloqueada (ADR-026)", () => {
  it("balconista não cria venda nem item por INSERT direto", async () => {
    await expect(asUser(db, clerk, () => db.query("insert into sales (total_amount) values (1)"))).rejects.toThrow(/fluxo oficial/);
  });

  it("venda pela RPC continua funcionando e não pode ser alterada direto", async () => {
    const r = await asUser(db, clerk, () => one<{ r: { sale: { id: string } } }>(
      "select register_sale($1::jsonb) as r",
      [JSON.stringify([{ product_id: product, quantity: 1, allocations: [{ lot_id: lot, quantity: 1 }] }])]));
    await expect(asUser(db, clerk, () => db.query("update sales set total_amount = 0 where id = $1", [r.r.sale.id])))
      .rejects.toThrow(/fluxo oficial/);
  });

  it("_impl chamada direto não grava (sem o marcador, o trigger recusa)", async () => {
    await expect(asUser(db, clerk, () => db.query("select register_sale_impl($1::jsonb)",
      [JSON.stringify([{ product_id: product, quantity: 1, allocations: [{ lot_id: lot, quantity: 1 }] }])])))
      .rejects.toThrow(/fluxo oficial/);
  });

  it("marcador não vaza entre transações", async () => {
    await asUser(db, clerk, () => db.query("select register_sale($1::jsonb)",
      [JSON.stringify([{ product_id: product, quantity: 1, allocations: [{ lot_id: lot, quantity: 1 }] }])]));
    await expect(asUser(db, clerk, () => db.query("insert into sales (total_amount) values (1)"))).rejects.toThrow(/fluxo oficial/);
  });

  it("exceções legítimas: criar inventário e cancelar rascunho de NF-e", async () => {
    await asUser(db, keeper, () => db.query("insert into inventory_counts (description) values ('Balanço')"));
    const n = (await one<{ id: string }>(
      "insert into nfe_imports (access_key, number, series, supplier_cnpj, issued_at, parsed, created_by) values ('1'||repeat('0',43), '1', '1', '11222333000181', now(), '{}', $1) returning id", [keeper])).id;
    await expect(asUser(db, keeper, () => db.query("update nfe_imports set status = 'cancelled', number = '9' where id = $1", [n])))
      .rejects.toThrow(/fluxo oficial/);
    await asUser(db, keeper, () => db.query("update nfe_imports set status = 'cancelled' where id = $1", [n]));
    await expect(asUser(db, keeper, () => db.query("insert into nfe_imports (access_key, number, series, supplier_cnpj, issued_at, parsed) values ('2'||repeat('0',43), '1', '1', '11222333000181', now(), '{}')")))
      .rejects.toThrow(/fluxo oficial/);
  });
});

describe("perfis (ADR-026)", () => {
  it("usuário não altera o próprio e-mail/CRF; gerente altera", async () => {
    await expect(asUser(db, rt, () => db.query("update profiles set crf_number = '999' where id = $1", [rt])))
      .rejects.toThrow(/Somente gerente/);
    await asUser(db, admin, () => db.query("update profiles set crf_number = '999', crf_uf = 'BA' where id = $1", [rt]));
  });

  it("último gerente continua protegido", async () => {
    await expect(asUser(db, admin, () => db.query("update profiles set role = 'clerk' where id = $1", [admin])))
      .rejects.toThrow(/último gerente/);
  });
});
