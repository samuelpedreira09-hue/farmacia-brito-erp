import { afterAll, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/contracts";
import { listLotRows } from "@/server/stock/lists";
import { asUser, createTestDb, createUser } from "../db/harness";

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

let db: Awaited<ReturnType<typeof createTestDb>> | undefined;
afterAll(() => db?.close());

it("consulta pelo ID exato e mantém o lote zerado quando solicitado", async () => {
  const database = db = await createTestDb();
  const user = await createUser(database, "stock_keeper");
  const { rows: [target] } = await database.query<{ id: string }>(`
    with product as (insert into products(name) values ('Produto teste') returning id),
    lots as (
      insert into lots (product_id, lot_number, expires_on, created_by)
      select id, number, app_today() + 30, $1 from product cross join (values ('A'), ('AA')) as v(number)
      returning id, lot_number
    ) select id from lots where lot_number = 'A'
  `, [user]);
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    const params = new URL(String(input)).searchParams;
    expect(params.get("lot_id")).toBe(`eq.${target.id}`);
    expect(params.has("balance")).toBe(false);
    const { rows } = await asUser(database, user, () => database.query(
      "select lot_id, lot_number, balance from v_lot_rows where lot_id = $1", [params.get("lot_id")!.slice(3)],
    ));
    return new Response(JSON.stringify(rows), { headers: { "content-type": "application/json", "content-range": "0-0/1" } });
  });
  const client = createClient<Database>("https://supabase.test", "test-key", {
    global: { fetch }, auth: { persistSession: false, autoRefreshToken: false },
  });
  expect(await listLotRows(client, {
    lot_id: target.id, only_with_balance: false, page: 1, pageSize: 10, sort: [],
  })).toEqual({ rows: [{ lot_id: target.id, lot_number: "A", balance: 0 }], total: 1, page: 1, pageSize: 10 });
}, 60_000);
