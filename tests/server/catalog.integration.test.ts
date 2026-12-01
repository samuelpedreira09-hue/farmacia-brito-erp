import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LotBalance, Product, ProductStock } from "../../src/lib/contracts";
import { buildAlerts } from "../../src/server/catalog/alerts";
import { rankProducts, toSearchHits } from "../../src/server/catalog/search";
import { asUser, createTestDb, createUser } from "../db/harness";

describe("Alertas e catálogo em PGlite", () => {
  let db: PGlite;
  let user: string;
  let products: Product[];
  let stock: ProductStock[];
  let lots: LotBalance[];
  let today: string;

  beforeAll(async () => {
    db = await createTestDb();
    user = await createUser(db, "admin");
    await db.exec(`
      update public.settings set expiry_critical_days = 2, expiry_warning_days = 4;
      insert into public.products (name, active_ingredient, ean, min_stock, active)
      values ('Outro', null, '7891234567895', 1, true),
             ('Ácido Alfa', null, null, 5, true),
             ('Bálsamo', 'Ácido Beta', null, 0, true),
             ('Gel ácido', null, null, 0, true),
             ('7891234567895 Prefixo', null, null, 0, true),
             ('Ácido inativo', null, null, 5, false);
    `);
    for (const [name, number, offset, quantity] of [
      ["Outro", "V", -1, 7],
      ["Ácido Alfa", "C", 2, 2],
      ["Bálsamo", "O", 5, 3],
      ["Ácido inativo", "A", 4, 3],
      ["Ácido inativo", "V2", -1, 1],
    ] as const) {
      const { rows: [lot] } = await db.query<{ lot_id: string; product_id: string }>(
        `insert into public.lots (product_id, lot_number, expires_on, created_by)
         select id, $2, public.app_today() + $3::integer, $4 from public.products where name = $1
         returning id as lot_id, product_id`,
        [name, number, offset, user],
      );
      await asUser(db, user, () => db.query("select public.register_movements($1::jsonb)", [
        JSON.stringify([{ ...lot, type: "entry", quantity, reason: "Carga de teste" }]),
      ]));
    }
    await asUser(db, user, async () => {
      products = (await db.query<Product>("select * from public.products")).rows;
      stock = (await db.query<ProductStock>("select * from public.product_stock")).rows;
      lots = (await db.query<LotBalance>("select lot_id, product_id, lot_number, expires_on::text, balance, expiry_status from public.lot_balances")).rows;
      today = (await db.query<{ today: string }>("select public.app_today()::text as today")).rows[0].today;
    });
  }, 30_000);

  afterAll(async () => { await db?.close(); });

  it("usa faixas configuradas e inclui alertas físicos de produtos inativos", () => {
    const alerts = buildAlerts(products, stock, lots, today, { limit: 100 });
    expect(alerts.filter((alert) => alert.lot_id).map(({ kind, lot_number, severity, days_to_expiry }) =>
      [kind, lot_number, severity, days_to_expiry])).toEqual([
      ["expired_with_stock", "V2", "high", -1],
      ["expired_with_stock", "V", "high", -1],
      ["expiry_critical", "C", "medium", 2],
      ["expiry_warning", "A", "low", 4],
    ]);
  });

  it("gera só ruptura para saldo vendável zero e só mínimo para saldo positivo abaixo do mínimo", () => {
    const alerts = buildAlerts(products, stock, lots, today, { limit: 100 });
    expect(alerts.filter((alert) => !alert.lot_id).map(({ kind, product_name, severity, balance }) =>
      [kind, product_name, severity, balance])).toEqual([
      ["out_of_stock", "Outro", "high", 0],
      ["below_min", "Ácido Alfa", "medium", 2],
    ]);
  });

  it("aplica seleção e limite depois de priorizar alertas", () => {
    const options = { kinds: ["expiry_warning", "out_of_stock"] as const, limit: 1 };
    expect(buildAlerts(products, stock, lots, today, { ...options, kinds: [...options.kinds] }))
      .toMatchObject([{ kind: "out_of_stock" }]);
    expect(buildAlerts(products, stock, lots, today, { limit: 10, kinds: [] })).toEqual([]);
  });

  it("prioriza EAN exato e usa o saldo vendável", () => {
    const ranked = rankProducts(products, "7891234567895", 2);
    expect(toSearchHits(ranked, stock)).toMatchObject([
      { name: "Outro", sellable_balance: 0 }, { name: "7891234567895 Prefixo" },
    ]);
  });

  it("busca por prefixo do nome ou DCB antes de contém, sem distinção de acento e caixa", () => {
    expect(rankProducts(products, "ACIDO", 10).map(({ name }) => name)).toEqual([
      "Ácido Alfa", "Bálsamo", "Gel ácido",
    ]);
    expect(rankProducts(products, "acido", 1).map(({ name }) => name)).toEqual(["Ácido Alfa"]);
  });
});
