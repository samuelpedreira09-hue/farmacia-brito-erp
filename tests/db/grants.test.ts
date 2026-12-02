import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDb } from "./harness";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
});

const priv = async (role: string, table: string, p: string) =>
  (await db.query<{ ok: boolean }>("select has_table_privilege($1, $2, $3) as ok", [role, table, p])).rows[0]!.ok;

describe("permissões endurecidas (ADR-012)", () => {
  it("anon não tem nenhum acesso a tabelas nem views", async () => {
    for (const t of ["public.products", "public.stock_movements", "public.v_lot_rows", "public.audit_log"]) {
      expect(await priv("anon", t, "SELECT")).toBe(false);
    }
  });

  it("authenticated não tem DELETE nem TRUNCATE em nada", async () => {
    for (const t of ["public.stock_movements", "public.audit_log", "public.products", "public.lots"]) {
      expect(await priv("authenticated", t, "DELETE")).toBe(false);
      expect(await priv("authenticated", t, "TRUNCATE")).toBe(false);
    }
  });

  it("authenticated não escreve na auditoria nem altera movimentos", async () => {
    expect(await priv("authenticated", "public.audit_log", "INSERT")).toBe(false);
    expect(await priv("authenticated", "public.stock_movements", "UPDATE")).toBe(false);
    expect(await priv("authenticated", "public.stock_movements", "INSERT")).toBe(true);
  });

  it("funções de trigger não são executáveis; RPCs sim", async () => {
    const fn = async (role: string, sig: string) =>
      (await db.query<{ ok: boolean }>("select has_function_privilege($1, $2, 'EXECUTE') as ok", [role, sig])).rows[0]!
        .ok;
    expect(await fn("authenticated", "public.stock_movements_guard()")).toBe(false);
    expect(await fn("anon", "public.has_role(public.app_role[])")).toBe(false);
    expect(await fn("authenticated", "public.register_movements(jsonb)")).toBe(true);
  });
});

describe("funções de trigger da F3 (ADR-020)", () => {
  it("não são executáveis por anon nem authenticated", async () => {
    for (const sig of ["public.stock_movements_loss_reason_guard()", "public.products_sngpc_unit_default()"]) {
      for (const role of ["anon", "authenticated"]) {
        const { rows } = await db.query<{ ok: boolean }>("select has_function_privilege($1, $2, 'EXECUTE') as ok", [role, sig]);
        expect(rows[0]!.ok).toBe(false);
      }
    }
  });
});
