import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

let db: PGlite;
let keeper: string, clerk: string, pharmacist: string;
let dipirona: string, clonazepam: string;

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;

async function lot(product: string, number: string, expiresSql: string, qty: number) {
  return asUser(db, keeper, async () => {
    const r = await one<{ r: { lot: { id: string } } }>(
      `select register_entry($1, $2, ${expiresSql}, $3, 'NF teste') as r`,
      [product, number, qty],
    );
    return r.r.lot.id;
  });
}
const balance = async (lotId: string) =>
  (await one<{ b: number }>("select balance as b from lot_balances where lot_id = $1", [lotId])).b;

beforeAll(async () => {
  db = await createTestDb();
  keeper = await createUser(db, "stock_keeper");
  clerk = await createUser(db, "clerk");
  pharmacist = await createUser(db, "pharmacist");
  dipirona = (
    await one<{ id: string }>(
      "insert into products (name, sale_price, cost_price) values ('Dipirona 500mg', 9.90, 4) returning id",
    )
  ).id;
  clonazepam = (
    await one<{ id: string }>(
      `insert into products (name, classification, controlled_list, sale_price, cost_price)
       values ('Clonazepam 2mg', 'controlled', 'B1', 20, 8) returning id`,
    )
  ).id;
});

describe("register_sale", () => {
  it("vende consumindo dois lotes, com preço do cadastro e total calculado no banco", async () => {
    const a = await lot(dipirona, "S-A", "app_today() + 5", 2);
    const b = await lot(dipirona, "S-B", "app_today() + 50", 5);
    const lines = [{ product_id: dipirona, quantity: 3, unit_price: 0.01, allocations: [
      { lot_id: a, quantity: 2 }, { lot_id: b, quantity: 1 },
    ] }];
    const { r } = await asUser(db, clerk, () =>
      one<{ r: { sale: { total_amount: number; status: string }; movements: unknown[] } }>(
        "select register_sale($1::jsonb) as r", [JSON.stringify(lines)],
      ),
    );
    expect(r.sale.status).toBe("completed");
    expect(Number(r.sale.total_amount)).toBeCloseTo(29.7); // 3 × 9,90 — ignora unit_price do cliente
    expect(r.movements).toHaveLength(2);
    expect(await balance(a)).toBe(0);
    expect(await balance(b)).toBe(4);
  });

  it("bloqueia controlado no balcão (exige dispensação)", async () => {
    const c = await lot(clonazepam, "C-1", "app_today() + 100", 5);
    const lines = [{ product_id: clonazepam, quantity: 1, allocations: [{ lot_id: c, quantity: 1 }] }];
    await expect(
      asUser(db, clerk, () => db.query("select register_sale($1::jsonb)", [JSON.stringify(lines)])),
    ).rejects.toThrow(/dispensação/);
  });

  it("rejeita alocação que não fecha e lote vencido, sem gravar nada", async () => {
    const ok = await lot(dipirona, "S-C", "app_today() + 80", 5);
    const expired = await lot(dipirona, "S-EXP", "app_today() - 2", 5);
    const salesBefore = (await one<{ n: number }>("select count(*)::int as n from sales")).n;
    await expect(
      asUser(db, clerk, () => db.query("select register_sale($1::jsonb)", [JSON.stringify([
        { product_id: dipirona, quantity: 3, allocations: [{ lot_id: ok, quantity: 2 }] },
      ])])),
    ).rejects.toThrow(/não fecha/);
    await expect(
      asUser(db, clerk, () => db.query("select register_sale($1::jsonb)", [JSON.stringify([
        { product_id: dipirona, quantity: 1, allocations: [{ lot_id: expired, quantity: 1 }] },
      ])])),
    ).rejects.toThrow(/vencido/);
    expect((await one<{ n: number }>("select count(*)::int as n from sales")).n).toBe(salesBefore);
  });

  it("estoquista não vende", async () => {
    const l = await lot(dipirona, "S-D", "app_today() + 80", 5);
    await expect(
      asUser(db, keeper, () => db.query("select register_sale($1::jsonb)", [JSON.stringify([
        { product_id: dipirona, quantity: 1, allocations: [{ lot_id: l, quantity: 1 }] },
      ])])),
    ).rejects.toThrow();
  });
});

describe("inventário", () => {
  it("fecha lançando só as diferenças contra o saldo no fechamento", async () => {
    const x = await lot(dipirona, "I-X", "app_today() + 200", 10);
    const y = await lot(dipirona, "I-Y", "app_today() + 200", 4);
    const countId = await asUser(db, keeper, async () => {
      const c = await one<{ id: string }>("insert into inventory_counts (description) values ('Gôndola G01') returning id");
      await db.query("select record_inventory_count($1, $2, 7)", [c.id, x]);
      await db.query("select record_inventory_count($1, $2, 9)", [c.id, x]); // recontagem substitui
      await db.query("select record_inventory_count($1, $2, 4)", [c.id, y]); // sem diferença
      return c.id;
    });
    const movs = await asUser(db, keeper, () =>
      db.query<{ quantity: number; lot_id: string }>("select * from close_inventory($1)", [countId]),
    );
    expect(movs.rows).toEqual([expect.objectContaining({ lot_id: x, quantity: -1 })]);
    expect(await balance(x)).toBe(9);
    const st = await one<{ status: string }>("select status from inventory_counts where id = $1", [countId]);
    expect(st.status).toBe("closed");
    await expect(asUser(db, keeper, () => db.query("select * from close_inventory($1)", [countId]))).rejects.toThrow(
      /não está aberto/,
    );
  });

  it("diferença em controlado exige RT", async () => {
    const c = await lot(clonazepam, "I-C", "app_today() + 200", 10);
    const countId = await asUser(db, keeper, async () => {
      const k = await one<{ id: string }>("insert into inventory_counts (description) values ('Controlados') returning id");
      await db.query("select record_inventory_count($1, $2, 8)", [k.id, c]);
      return k.id;
    });
    await expect(asUser(db, keeper, () => db.query("select * from close_inventory($1)", [countId]))).rejects.toThrow(
      /farmacêutico RT/,
    );
    await asUser(db, pharmacist, () => db.query("select * from close_inventory($1)", [countId]));
    expect(await balance(c)).toBe(8);
  });
});

describe("confirm_nfe_import", () => {
  // F4 (ADR-026): INSERT direto em nfe_imports só fora do contexto de usuário; o app usa create_nfe_draft
  async function draft(key: string) {
    return (async () => {
      const n = await one<{ id: string }>(
        `insert into nfe_imports (access_key, number, series, issued_at, supplier_cnpj, total_amount, created_by, parsed)
         values ($1, '1234', '1', now(), '11222333000181', 100, $2,
           '{"emit":{"legal_name":"Distribuidora Teste Ltda","trade_name":"Dist Teste","address":{"cidade":"Feira de Santana","uf":"BA"}}}')
         returning id`,
        [key, keeper],
      );
      const i1 = await one<{ id: string }>(
        `insert into nfe_import_items (nfe_import_id, item_number, description, quantity, unit_cost)
         values ($1, 1, 'DIPIRONA 500MG', 10, 3.5) returning id`, [n.id]);
      const i2 = await one<{ id: string }>(
        `insert into nfe_import_items (nfe_import_id, item_number, description, ean, quantity, unit_cost)
         values ($1, 2, 'NOVO PRODUTO XYZ', '7891234567895', 6, 2) returning id`, [n.id]);
      return { id: n.id, i1: i1.id, i2: i2.id };
    })();
  }

  it("cria fornecedor e produto novo, lança lotes e marca como confirmada", async () => {
    const d = await draft("1".repeat(44));
    const items = [
      { item_id: d.i1, product_id: dipirona, lot_number: "nf-1", expires_on: "2028-01-31" },
      { item_id: d.i2, new_product: { name: "Produto XYZ", ean: "7891234567895", sale_price: 5 },
        lot_number: "nf-2", expires_on: "2028-02-29" },
    ];
    const { r } = await asUser(db, keeper, () =>
      one<{ r: { import: { status: string; supplier_id: string }; entries: unknown[]; created_product_ids: string[] } }>(
        "select confirm_nfe_import($1, $2::jsonb) as r", [d.id, JSON.stringify(items)],
      ),
    );
    expect(r.import.status).toBe("confirmed");
    expect(r.entries).toHaveLength(2);
    expect(r.created_product_ids).toHaveLength(1);
    const sup = await one<{ legal_name: string }>("select legal_name from suppliers where id = $1", [r.import.supplier_id]);
    expect(sup.legal_name).toBe("Distribuidora Teste Ltda");
    const lotRow = await one<{ unit_cost: string; nfe_import_id: string }>(
      "select unit_cost, nfe_import_id from lots where lot_number = 'NF-1'");
    expect(Number(lotRow.unit_cost)).toBe(3.5);
    expect(lotRow.nfe_import_id).toBe(d.id);
    await expect(
      asUser(db, keeper, () => db.query("select confirm_nfe_import($1, $2::jsonb)", [d.id, JSON.stringify(items)])),
    ).rejects.toThrow(/já foi confirmada/);
  });

  it("exige decisão para todos os itens e não grava nada se faltar", async () => {
    const d = await draft("2".repeat(44));
    const lotsBefore = (await one<{ n: number }>("select count(*)::int as n from lots")).n;
    await expect(
      asUser(db, keeper, () => db.query("select confirm_nfe_import($1, $2::jsonb)", [d.id, JSON.stringify([
        { item_id: d.i1, product_id: dipirona, lot_number: "X1", expires_on: "2028-01-31" },
      ])])),
    ).rejects.toThrow(/Confira todos os 2 itens/);
    expect((await one<{ n: number }>("select count(*)::int as n from lots")).n).toBe(lotsBefore);
  });

  it("NF-e duplicada (mesma chave) é rejeitada", async () => {
    await expect(draft("1".repeat(44))).rejects.toThrow(/duplicate|unique/i);
  });
});

describe("dashboard_summary", () => {
  it("retorna todos os campos do contrato com números coerentes", async () => {
    const { s } = await asUser(db, pharmacist, () =>
      one<{ s: Record<string, unknown> & { expiry_timeline: unknown[]; action_today: Record<string, number> } }>(
        "select dashboard_summary() as s",
      ),
    );
    for (const k of ["stock_value", "expiring_30", "expiring_60", "expiring_90", "losses_month_value", "stockouts", "top_idle"]) {
      expect(s).toHaveProperty(k);
    }
    expect(s.expiry_timeline).toHaveLength(12);
    expect(s.action_today.expired_to_remove).toBeGreaterThanOrEqual(1); // lote S-EXP vencido com saldo
    expect(Number(s.stock_value)).toBeGreaterThan(0);
    expect(Number(s.expiring_30)).toBeLessThanOrEqual(Number(s.expiring_60));
  });
});
