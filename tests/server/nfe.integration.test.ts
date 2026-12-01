import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { ConfirmNfeOutput, NfeImport, NfeImportItem } from "@/lib/contracts";
import { parseNfe } from "@/server/nfe/parse";
import { buildNfeDraft } from "@/server/nfe/repository";
import { asUser, createTestDb, createUser } from "../db/harness";

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

let db: PGlite;
let keeper: string;
beforeAll(async () => {
  db = await createTestDb();
  keeper = await createUser(db, "stock_keeper");
}, 30_000);
afterAll(async () => { await db?.close(); });

it("grava o XML como rascunho, sugere por EAN e confirma dois lotes atomicamente", async () => {
  const parsed = parseNfe(readFileSync(new URL("../fixtures/nfe/nfe-dois-lotes.xml", import.meta.url), "utf8"));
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

  const decisions = draft.items.map((item) => ({
    item_id: item.id, product_id: product.id, lot_number: item.lot_number,
    expires_on: item.expires_on, manufactured_on: item.manufactured_on,
  }));
  const { rows: [record] } = await asUser(db, keeper, () => db.query<{ result: ConfirmNfeOutput }>(
    "select public.confirm_nfe_import($1,$2::jsonb) as result", [draft.import.id, JSON.stringify(decisions)],
  ));
  expect(record.result.import.status).toBe("confirmed");
  expect(record.result.import.supplier_id).toEqual(expect.any(String));
  expect(record.result.entries.map(({ lot, movement }) => [lot.lot_number, movement.quantity]))
    .toEqual([["LOTE-TYL-L1", 6], ["LOTE-TYL-L2", 4]]);
  expect((await db.query("select total_balance from public.product_stock where product_id = $1", [product.id])).rows)
    .toEqual([{ total_balance: 10 }]);
});
