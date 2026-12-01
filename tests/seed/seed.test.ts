import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDb } from "../db/harness";
import { isValidCnpj, isValidEan } from "@/lib/validators";

const SEED_DIR = join(process.cwd(), "supabase", "seed");
const SEED_FILES = ["00_users.sql", "10_catalog.sql", "20_lots.sql"];

const STOCK_KEEPER_ID = "00000000-0000-4000-8000-000000000004";
const ADDRESS_KEYS = ["bairro", "cep", "cidade", "logradouro", "numero", "uf"];

let db: PGlite;

async function scalar<T>(sql: string): Promise<T> {
  const { rows } = await db.query<T>(sql);
  return rows[0]!;
}

beforeAll(async () => {
  db = await createTestDb();
  for (const file of SEED_FILES) {
    await db.exec(readFileSync(join(SEED_DIR, file), "utf8"));
  }
}, 120_000);

describe("seed: catálogo", () => {
  it("tem os 15 laboratórios esperados", async () => {
    const { rows } = await db.query<{ name: string; cnpj: string | null }>(
      "select name, cnpj from manufacturers order by name",
    );
    expect(rows).toHaveLength(15);
    const names = rows.map((r) => r.name);
    for (const expected of [
      "EMS",
      "Eurofarma",
      "Aché",
      "Medley",
      "Neo Química",
      "Germed",
      "Cimed",
      "Prati-Donaduzzi",
      "Biolab",
      "Libbs",
      "Sanofi",
      "Novo Nordisk",
      "Bayer",
      "Hypera",
      "Teuto",
    ]) {
      expect(names).toContain(expected);
    }
    for (const row of rows) {
      if (row.cnpj !== null) expect(isValidCnpj(row.cnpj)).toBe(true);
    }
  });

  it("tem 10 distribuidoras com CNPJ válido e endereço na Bahia", async () => {
    const { rows } = await db.query<{
      cnpj: string;
      legal_name: string;
      address: Record<string, string> | null;
    }>("select cnpj, legal_name, address from suppliers");

    expect(rows).toHaveLength(10);
    expect(new Set(rows.map((r) => r.cnpj)).size).toBe(10);
    for (const row of rows) {
      expect(isValidCnpj(row.cnpj)).toBe(true);
      expect(row.legal_name.length).toBeGreaterThan(0);
      expect(row.address).not.toBeNull();
      expect(Object.keys(row.address!).sort()).toEqual(ADDRESS_KEYS);
      expect(["Feira de Santana", "Salvador"]).toContain(row.address!.cidade);
      expect(row.address!.uf).toBe("BA");
      expect(row.address!.cep).toMatch(/^\d{5}-\d{3}$/);
    }
  });

  it("tem 200 produtos com EAN-13 válido, único e começando com 789", async () => {
    const { rows } = await db.query<{
      ean: string;
      name: string;
      active_ingredient: string | null;
      presentation: string | null;
      anvisa_registry: string | null;
      ncm: string | null;
      manufacturer_id: string | null;
      classification: string;
      cost_price: string;
      sale_price: string;
      pmc: string | null;
      min_stock: number;
      location_aisle: string | null;
      location_shelf: string | null;
    }>("select * from products order by ean");

    expect(rows).toHaveLength(200);
    expect(new Set(rows.map((r) => r.ean)).size).toBe(200);

    for (const row of rows) {
      expect(row.ean).toMatch(/^789\d{10}$/);
      expect(isValidEan(row.ean)).toBe(true);
      expect(row.name.trim().length).toBeGreaterThan(0);
      expect(row.active_ingredient?.trim().length ?? 0).toBeGreaterThan(0);
      expect(row.presentation?.trim().length ?? 0).toBeGreaterThan(0);
      expect(row.anvisa_registry).toMatch(/^\d{13}$/);
      expect(row.ncm).toMatch(/^\d{8}$/);
      expect(row.manufacturer_id).not.toBeNull();
      expect(row.min_stock).toBeGreaterThanOrEqual(0);
      expect(row.min_stock).toBeLessThanOrEqual(20);
      expect(row.location_aisle).toMatch(/^G(0[1-9]|1[0-2])$/);
      expect(row.location_shelf).toMatch(/^P[1-5]$/);
      const cost = Number(row.cost_price);
      const sale = Number(row.sale_price);
      const pmc = Number(row.pmc);
      expect(cost).toBeGreaterThan(0);
      expect(sale).toBeGreaterThan(cost);
      expect(pmc).toBeGreaterThanOrEqual(sale);
    }
  });

  it("respeita as contagens por classificação", async () => {
    const { rows } = await db.query<{ classification: string; n: number }>(
      "select classification, count(*)::int as n from products group by classification",
    );
    const byClass = Object.fromEntries(rows.map((r) => [r.classification, r.n]));
    expect(byClass).toEqual({
      free: 80,
      red_label: 70,
      controlled: 20,
      antimicrobial: 25,
      glp1: 5,
    });
    expect((byClass.free ?? 0) + (byClass.red_label ?? 0)).toBe(150);
  });

  it("controlados usam as listas da Portaria 344/98 (2 A1, 10 B1, 8 C1)", async () => {
    const { rows } = await db.query<{ controlled_list: string | null; n: number }>(
      `select controlled_list, count(*)::int as n
       from products where classification = 'controlled' group by controlled_list`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.controlled_list, r.n]))).toEqual({
      A1: 2,
      B1: 10,
      C1: 8,
    });

    const others = await scalar<{ n: number }>(
      "select count(*)::int as n from products where classification <> 'controlled' and controlled_list is not null",
    );
    expect(others.n).toBe(0);
  });
});

describe("seed: lotes e estoque", () => {
  it("todo produto tem de 1 a 3 lotes", async () => {
    const semLote = await scalar<{ n: number }>(
      `select count(*)::int as n from products p
       where not exists (select 1 from lots l where l.product_id = p.id)`,
    );
    expect(semLote.n).toBe(0);

    const foraDaFaixa = await scalar<{ n: number }>(
      `select count(*)::int as n from (
         select product_id from lots group by product_id having count(*) < 1 or count(*) > 3
       ) x`,
    );
    expect(foraDaFaixa.n).toBe(0);
  });

  it("cada lote tem exatamente uma entrada e nenhum saldo é negativo", async () => {
    const lotes = await scalar<{ n: number }>("select count(*)::int as n from lots");
    expect(lotes.n).toBeGreaterThanOrEqual(200);

    const movimentosPorLote = await scalar<{ n: number }>(
      `select count(*)::int as n from lots l
       where (select count(*) from stock_movements m where m.lot_id = l.id and m.type = 'entry') <> 1`,
    );
    expect(movimentosPorLote.n).toBe(0);

    const invalidos = await scalar<{ n: number; min_qty: number; max_qty: number }>(
      `select count(*)::int as n, min(quantity)::int as min_qty, max(quantity)::int as max_qty
       from stock_movements`,
    );
    expect(invalidos.n).toBe(lotes.n);
    expect(invalidos.min_qty).toBeGreaterThanOrEqual(5);
    expect(invalidos.max_qty).toBeLessThanOrEqual(120);

    const finalidades = await scalar<{ n: number }>(
      `select count(*)::int as n from stock_movements
       where type <> 'entry' or reason <> 'Carga inicial (seed)' or user_id <> '${STOCK_KEEPER_ID}'`,
    );
    expect(finalidades.n).toBe(0);

    const negativos = await scalar<{ n: number; menor: number | null }>(
      "select count(*)::int as n, min(balance) as menor from lot_balances where balance < 0",
    );
    expect(negativos.n).toBe(0);

    const saldoDivergente = await scalar<{ n: number }>(
      `select count(*)::int as n from lots l
       join lot_balances lb on lb.lot_id = l.id
       join stock_movements m on m.lot_id = l.id
       where lb.balance <> m.quantity`,
    );
    expect(saldoDivergente.n).toBe(0);
  });

  it("tem lotes em todas as faixas de validade, com a distribuição esperada", async () => {
    const faixas = await scalar<{ expired: number; critical: number; warning: number; ok: number }>(
      `select
         count(*) filter (where expires_on < current_date)::int as expired,
         count(*) filter (where expires_on >= current_date and expires_on <= current_date + 30)::int as critical,
         count(*) filter (where expires_on > current_date + 30 and expires_on <= current_date + 90)::int as warning,
         count(*) filter (where expires_on > current_date + 90)::int as ok
       from lots`,
    );

    expect(faixas.expired).toBeGreaterThan(0);
    expect(faixas.critical).toBeGreaterThan(0);
    expect(faixas.warning).toBeGreaterThan(0);
    expect(faixas.ok).toBeGreaterThan(0);

    const total = faixas.expired + faixas.critical + faixas.warning + faixas.ok;
    const pct = (n: number) => (n / total) * 100;
    expect(pct(faixas.expired)).toBeGreaterThanOrEqual(3);
    expect(pct(faixas.expired)).toBeLessThanOrEqual(7);
    expect(pct(faixas.critical)).toBeGreaterThanOrEqual(8);
    expect(pct(faixas.critical)).toBeLessThanOrEqual(12);
    expect(pct(faixas.warning)).toBeGreaterThanOrEqual(13);
    expect(pct(faixas.warning)).toBeLessThanOrEqual(17);
    expect(pct(faixas.ok)).toBeGreaterThanOrEqual(68);
    expect(pct(faixas.ok)).toBeLessThanOrEqual(72);
  });

  it("espelha as faixas em public.expiry_status", async () => {
    const { rows } = await db.query<{ status: string; n: number }>(
      `select public.expiry_status(expires_on) as status, count(*)::int as n
       from lots group by 1 order by 1`,
    );
    const byStatus = Object.fromEntries(rows.map((r) => [r.status, r.n]));
    expect(Object.keys(byStatus).sort()).toEqual(["critical", "expired", "ok", "warning"]);
    for (const n of Object.values(byStatus)) expect(n).toBeGreaterThan(0);
  });
});
