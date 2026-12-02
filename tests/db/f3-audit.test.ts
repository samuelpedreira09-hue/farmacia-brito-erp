import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

let db: PGlite;
let admin: string, clerk: string;
let product: string;

beforeAll(async () => {
  db = await createTestDb();
  admin = await createUser(db, "admin", "Gerente Teste");
  clerk = await createUser(db, "clerk");
  product = (await db.query<{ id: string }>("insert into products (name, sale_price) values ('Dipirona', 9) returning id")).rows[0]!.id;
  await asUser(db, admin, () => db.query("update products set sale_price = 10.5 where id = $1", [product]));
});

describe("v_audit_rows (ADR-022)", () => {
  it("mostra quem alterou o preço e quais campos mudaram", async () => {
    const { rows } = await asUser(db, admin, () =>
      db.query<{ action: string; changed_by_name: string; changed_fields: string[] }>(
        "select action, changed_by_name, changed_fields from v_audit_rows where table_name = 'products' and record_id = $1 order by id", [product]),
    );
    expect(rows.map((r) => r.action)).toEqual(["INSERT", "UPDATE"]);
    expect(rows[0]!.changed_by_name).toBe("Sistema");
    expect(rows[1]).toMatchObject({ changed_by_name: "Gerente Teste", changed_fields: ["sale_price"] });
  });

  it("só admin lê a auditoria", async () => {
    const { rows } = await asUser(db, clerk, () => db.query<{ n: number }>("select count(*)::int as n from v_audit_rows"));
    expect(rows[0]!.n).toBe(0);
  });
});

describe("usuários (ADR-022)", () => {
  it("e-mail preenchido a partir do auth e trava do último gerente", async () => {
    const r = await db.query<{ email: string }>("select email from profiles where id = $1", [admin]);
    expect(r.rows[0]!.email).toBe("Gerente Teste@test.local");
    await expect(asUser(db, admin, () => db.query("update profiles set role = 'clerk' where id = $1", [admin])))
      .rejects.toThrow(/último gerente/);
    const second = await createUser(db, "admin", "Outro Gerente");
    await asUser(db, admin, () => db.query("update profiles set active = false where id = $1", [second]));
  });
});
