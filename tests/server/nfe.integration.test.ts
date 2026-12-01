import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { ConfirmNfeOutput, NfeImport, NfeImportItem } from "@/lib/contracts";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { confirmNfe } from "@/server/actions/nfe";
import { parseNfe } from "@/server/nfe/parse";
import { buildNfeDraft } from "@/server/nfe/repository";
import { asUser, createTestDb, createUser } from "../db/harness";

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

let db: PGlite;
let keeper: string;
beforeAll(async () => {
  db = await createTestDb();
  keeper = await createUser(db, "stock_keeper");
});
afterAll(async () => { await db?.close(); });

it("grava o XML como rascunho, sugere por EAN e confirma dois lotes atomicamente", async () => {
  const parsed = parseNfe(readFileSync(new URL("../fixtures/nfe/nfe-dois-lotes.xml", import.meta.url), "utf8").replace("<qTrib>10.0000</qTrib>", "<qTrib>120.0000</qTrib>"));
  const { rows: [product] } = await db.query<Parameters<typeof buildNfeDraft>[2][number]>(
    "insert into public.products(name,ean) values ('Paracetamol', $1) returning id,name,ean,presentation,classification,search_name",
    [parsed.items[0].ean],
  );
  const createDraft = async () => (await db.query<{ result: { import: NfeImport; items: NfeImportItem[] } }>(
    "select public.create_nfe_draft($1::jsonb,$2::jsonb) as result",
    [JSON.stringify(parsed.header), JSON.stringify(parsed.items)],
  )).rows[0].result;

  const draft = await asUser(db, keeper, createDraft);
  const prepared = buildNfeDraft(draft.import, draft.items, [product]);
  expect(prepared.supplier).toMatchObject({ cnpj: "10000000000064", exists: false });
  expect(prepared.items.map(({ match, suggested_product }) => [match, suggested_product?.id]))
    .toEqual([["ean", product.id], ["ean", product.id]]);
  await expect(asUser(db, keeper, createDraft)).rejects.toMatchObject({ code: "23505" });

  expect(draft.items.map((item) => item.units_per_package)).toEqual([12, 12]);
  const decisions = draft.items.map((item, index) => ({
    item_id: item.id, product_id: product.id, lot_number: item.lot_number,
    expires_on: item.expires_on, manufactured_on: item.manufactured_on ?? undefined, units_per_package: index === 0 ? 8 : undefined,
  }));
  const rpc = vi.fn(async (name: string, args?: { p_import_id: string; p_items: unknown }) => {
    if (name === "current_app_role") return { data: "stock_keeper", error: null };
    if (name !== "confirm_nfe_import" || !args) throw new Error("RPC inesperada");
    const { rows } = await asUser(db, keeper, () => db.query<{ result: ConfirmNfeOutput }>(
      "select public.confirm_nfe_import($1,$2::jsonb) as result", [args.p_import_id, JSON.stringify(args.p_items)],
    ));
    return { data: rows[0].result, error: null };
  });
  vi.mocked(createSupabaseServerClient).mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: keeper } }, error: null }) },
    rpc,
  } as never);
  const result = await confirmNfe({ import_id: draft.import.id, items: decisions });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error.message);
  expect(result.data.import.status).toBe("confirmed");
  expect(result.data.import.supplier_id).toEqual(expect.any(String));
  expect(result.data.entries.map(({ lot, movement }) => [lot.lot_number, movement.quantity, lot.unit_cost]))
    .toEqual([["LOTE-TYL-L1", 48, 1.3625], ["LOTE-TYL-L2", 48, 0.9083]]);
  expect((await db.query("select total_balance from public.product_stock where product_id = $1", [product.id])).rows)
    .toEqual([{ total_balance: 96 }]);
});
