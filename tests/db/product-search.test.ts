import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDb } from "./harness";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    insert into products (name, active_ingredient) values
      ('Ácido Acetilsalicílico 100mg', 'Ácido acetilsalicílico'),
      ('Novalgina', 'Dipirona monoidratada'),
      ('Dipirona Genérico', 'DIPIRONA');
  `);
}, 60_000);

describe("busca normalizada de produtos", () => {
  it("search_normalize remove acento e caixa", async () => {
    const { rows } = await db.query<{ s: string }>("select search_normalize('Ação ÇÃO Ñandú') as s");
    expect(rows[0]!.s).toBe("acao cao nandu");
  });

  it("colunas geradas permitem busca por prefixo e contém sem acento", async () => {
    const prefix = await db.query<{ name: string }>(
      "select name from products where active and (search_name like 'acido%' or search_ingredient like 'acido%')",
    );
    expect(prefix.rows.map((r) => r.name)).toEqual(["Ácido Acetilsalicílico 100mg"]);
    const contains = await db.query<{ n: number }>(
      "select count(*)::int as n from products where search_name like '%dipirona%' or search_ingredient like '%dipirona%'",
    );
    expect(contains.rows[0]!.n).toBe(2);
  });
});
