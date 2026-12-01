import { createClient } from "@supabase/supabase-js";
import type { Database, ProductRow } from "@/lib/contracts";
import { fetchProductPage } from "@/server/catalog/list";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createProduct } from "@/server/actions/products";
import { unwrap } from "@/server/actions/run-action";
import { parseDashboardSummary } from "@/server/dashboard/summary";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { asUser, createTestDb, createUser } from "../db/harness";

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

describe("Catálogo e dashboard da F2 em PGlite", () => {
  let db: PGlite;
  let keeper: string;
  let productId: string;

  beforeAll(async () => {
    db = await createTestDb();
    keeper = await createUser(db, "stock_keeper");
    const { rows } = await db.query<{ id: string }>(
      "insert into public.products (name, sale_price, min_stock) values ('Produto de teste', 10, 5) returning id",
    );
    productId = rows[0].id;
  }, 30_000);

  afterAll(async () => { await db?.close(); });

  it("rejeita a criação de controlado sem lista antes de gravar", async () => {
    expect(await createProduct({ name: "Produto controlado", classification: "controlled" }))
      .toMatchObject({ ok: false, error: { code: "VALIDATION", fieldErrors: { controlled_list: expect.any(Array) } } });
    expect(createSupabaseServerClient).not.toHaveBeenCalled();
  });

  it("mapeia a recusa de alteração de preço pelo estoquista", async () => {
    try {
      await asUser(db, keeper, () => db.query(
        "update public.products set sale_price = $1 where id = $2", [12, productId],
      ));
      expect.fail("A alteração de preço deveria ser bloqueada");
    } catch (error) {
      const { code, message } = error as { code: string; message: string };
      await expect(unwrap({ data: null, error: { code, message } })).rejects.toMatchObject({
        code: "RT_REQUIRED", message: "Somente gerente/administrador altera preços.",
      });
    }
    expect((await db.query("select sale_price::int as price from public.products where id = $1", [productId])).rows)
      .toEqual([{ price: 10 }]);
  });

  it("valida a forma completa do dashboard e converte numeric textual", async () => {
    const { rows } = await asUser(db, keeper, () => db.query<{ summary: Record<string, unknown> }>(
      "select public.dashboard_summary() as summary",
    ));
    const summary = parseDashboardSummary({ ...rows[0].summary, stock_value: "0.00" });
    expect(summary).toEqual({
      stock_value: 0, expiring_30: 0, expiring_60: 0, expiring_90: 0, losses_month_value: 0, stockouts: 1,
      expiry_timeline: Array.from({ length: 12 }, () => ({ week_start: expect.any(String), lots: 0, units: 0, value: 0 })),
      action_today: { expired_to_remove: 0, below_min: 0, controlled_pending: 0 }, top_idle: [],
    });
  });

  it("filtra e pagina produtos pelo saldo, classificação, fabricante e texto normalizado", async () => {
    const manufacturer = (await db.query<{ id: string }>(
      "insert into public.manufacturers(name) values ('Laboratório A') returning id",
    )).rows[0].id;
    await db.query(
      `insert into public.products(name, manufacturer_id, classification, min_stock, active)
       select 'Ácido ' || lpad(i::text, 2, '0'), $1,
              (case when i = 12 then 'red_label' else 'free' end)::public.product_class,
              case when i = 13 then 0 else 3 end, i <> 14
       from generate_series(1, 14) as g(i)`,
      [manufacturer],
    );
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      const url = new URL(String(input));
      expect(url.pathname).toBe("/rest/v1/v_product_rows");
      expect(url.searchParams.get("active")).toBe("eq.true");
      expect(url.searchParams.get("classification")).toBe("in.(free)");
      expect(url.searchParams.get("manufacturer_id")).toBe(`eq.${manufacturer}`);
      expect(url.searchParams.get("below_min")).toBe("eq.true");
      expect(url.searchParams.get("search_text")).toBe("ilike.%acido%");
      expect(url.searchParams.get("order")).toBe("name.asc,id.asc");

      const { rows } = await asUser(db, keeper, () => db.query<Pick<ProductRow, "name" | "manufacturer_name" | "sellable_balance" | "below_min"> & { total: number }>(
        `select name, manufacturer_name, sellable_balance, below_min, count(*) over()::int as total
         from public.v_product_rows where active and below_min and classification = 'free'
           and manufacturer_id = $1 and search_text ilike $2 order by name, id limit $3 offset $4`,
        [manufacturer, "%acido%", Number(url.searchParams.get("limit")), Number(url.searchParams.get("offset"))],
      ));
      return new Response(JSON.stringify(rows.map(({ name, manufacturer_name, sellable_balance, below_min }) =>
        ({ name, manufacturer_name, sellable_balance, below_min }))), {
        headers: { "content-type": "application/json", "content-range": `10-10/${rows[0].total}` },
      });
    });
    const client = createClient<Database>("https://supabase.example.test", "test-key", {
      global: { fetch }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const page = await fetchProductPage(client, {
      page: 2, pageSize: 10, sort: [{ id: "name", desc: false }], q: "Ácido",
      active: true, below_min: true, manufacturer_id: manufacturer, classification: ["free"],
    });
    expect(page).toEqual({
      page: 2, pageSize: 10, total: 11,
      rows: [{ name: "Ácido 11", manufacturer_name: "Laboratório A", sellable_balance: 0, below_min: true }],
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });});
