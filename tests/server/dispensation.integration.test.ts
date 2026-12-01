import { createClient } from "@supabase/supabase-js";
import type { Database, DispensationRow } from "@/lib/contracts";
import { fetchDispensationPage } from "@/server/dispensation/list";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cancelDispensation, createDispensation, finalizeDispensation } from "@/server/actions/dispensation";
import { asUser, createTestDb, createUser } from "../db/harness";

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

let db: PGlite;
let clerk: string;
let rt: string;
let today: string;
let older: string;
let b1: string;
let glp1: string;
let firstLot: string;
let secondLot: string;

beforeAll(async () => {
  db = await createTestDb();
  const keeper = await createUser(db, "stock_keeper");
  clerk = await createUser(db, "clerk");
  rt = await createUser(db, "pharmacist");
  const { rows: [day] } = await db.query<{ today: string; older: string }>(
    "select app_today()::text as today, (app_today()-31)::text as older",
  );
  ({ today, older } = day);
  const { rows } = await db.query<{ id: string; classification: string }>(
    "insert into products(name,classification,controlled_list,sale_price) values ('Clonazepam','controlled','B1',20), ('GLP-1 teste','glp1',null,100) returning id,classification",
  );
  b1 = rows.find((product) => product.classification === "controlled")!.id;
  glp1 = rows.find((product) => product.classification === "glp1")!.id;
  async function addLot(product: string, number: string, days: number, quantity: number) {
    const { rows } = await asUser(db, keeper, () => db.query<{ result: { lot: { id: string } } }>(
      "select register_entry($1,$2,app_today()+$3::int,$4,'Entrada teste') as result",
      [product, number, days, quantity],
    ));
    return rows[0].result.lot.id;
  }
  await addLot(b1, "Vencido", -1, 20);
  firstLot = await addLot(b1, "Hoje", 0, 2);
  secondLot = await addLot(b1, "Amanhã", 1, 5);
  await addLot(glp1, "GLP1", 10, 3);
});

afterAll(async () => { await db?.close(); });

async function useClient(user: string, role: string) {
  const rows = {
    products: (await db.query("select id,name,classification,active from public.products")).rows,
    lots: (await db.query("select id,product_id,lot_number,expires_on::text,created_at::text from public.lots")).rows,
    lot_balances: (await db.query("select lot_id,balance from public.lot_balances")).rows,
  };
  const rpc = vi.fn(async (name: string, args?: { p_prescription?: unknown; p_lines?: unknown; p_dispensation_id?: string }) => {
    if (name === "current_app_role") return { data: role, error: null };
    if (name === "app_today") return { data: today, error: null };
    const statements: Record<string, [string, unknown[]]> = {
      create_dispensation: ["select create_dispensation($1::jsonb,$2::jsonb) as result",
        [JSON.stringify(args?.p_prescription), JSON.stringify(args?.p_lines)]],
      finalize_dispensation: ["select finalize_dispensation($1) as result", [args?.p_dispensation_id]],
      cancel_dispensation: ["select to_jsonb(cancel_dispensation($1)) as result", [args?.p_dispensation_id]],
    };
    const [sql, parameters] = statements[name];
    try {
      const response = await asUser(db, user, () => db.query<{ result: unknown }>(sql, parameters));
      return { data: response.rows[0].result, error: null };
    } catch (error) {
      return { data: null, error };
    }
  });
  const from = (name: keyof typeof rows) => {
    const result = Promise.resolve({ data: rows[name], error: null });
    return {
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      gt: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn(() => result),
      then: result.then.bind(result),
    };
  };
  vi.mocked(createSupabaseServerClient).mockResolvedValue({
    from, rpc, auth: { getUser: async () => ({ data: { user: { id: user } }, error: null }) },
  } as never);
  return rpc;
}

const prescription = (kind: string, extra: object = {}) => ({
  kind, prescriber_name: "Dra. Ana Souza", prescriber_council: "CRM", prescriber_number: "12345",
  prescriber_uf: "ba", patient_name: "Paciente de teste", prescribed_on: today, ...extra,
});
const notification = () => prescription("notification_b", { patient_document: "52998224725", notification_number: "BA123" });

async function balances() {
  const { rows } = await db.query<{ balance: number }>(
    "select balance from lot_balances where lot_id = any($1::uuid[]) order by expires_on", [[firstLot, secondLot]],
  );
  return rows.map(({ balance }) => balance);
}

it("registra por FEFO, mantém o saldo pendente e só dá baixa quando o RT finaliza", async () => {
  await useClient(clerk, "clerk");
  const result = await createDispensation({
    prescription: notification(),
    items: [{ product_id: b1, quantity: 1 }, { product_id: b1, quantity: 3 }],
  });
  if (!result.ok) throw new Error(result.error.message);
  const { dispensation, items } = result.data;
  expect(dispensation.status).toBe("pending");
  expect(items.map(({ lot_id, quantity }) => [lot_id, quantity])).toEqual([[firstLot, 2], [secondLot, 2]]);
  expect(await balances()).toEqual([2, 5]);

  const input = { dispensation_id: dispensation.id };
  expect(await finalizeDispensation(input)).toMatchObject({ ok: false, error: { code: "RT_REQUIRED", message: expect.stringContaining("farmacêutico RT") } });
  await useClient(rt, "pharmacist");
  expect(await finalizeDispensation(input)).toMatchObject({ ok: true, data: { dispensation: { status: "finalized" }, sale: { total_amount: 80 } } });
  expect(await balances()).toEqual([0, 3]);
});

it("repassa o erro de lista B sem CPF e de receita vencida", async () => {
  await useClient(clerk, "clerk");
  const items = [{ product_id: b1, quantity: 1 }];
  expect(await createDispensation({ prescription: prescription("notification_b", { notification_number: "BA123" }), items }))
    .toMatchObject({ ok: false, error: { code: "BUSINESS_RULE", message: expect.stringContaining("documento do paciente") } });
  expect(await createDispensation({ prescription: { ...notification(), prescribed_on: older }, items }))
    .toMatchObject({ ok: false, error: { code: "BUSINESS_RULE", message: expect.stringContaining("Receita vencida") } });
});

it("rejeita saldo insuficiente sem abrir uma dispensação", async () => {
  const rpc = await useClient(clerk, "clerk");
  const result = await createDispensation({ prescription: notification(), items: [{ product_id: b1, quantity: 30 }] });
  expect(result).toMatchObject({ ok: false, error: { code: "INSUFFICIENT_STOCK" } });
  expect(rpc.mock.calls.map(([name]) => name)).not.toContain("create_dispensation");
});

it("aceita GLP-1 com receita comum retida e cancela enquanto pendente", async () => {
  await useClient(clerk, "clerk");
  const result = await createDispensation({
    prescription: prescription("common"), items: [{ product_id: glp1, quantity: 2 }],
  });
  if (!result.ok) throw new Error(result.error.message);
  const input = { dispensation_id: result.data.dispensation.id };
  expect(await cancelDispensation(input)).toMatchObject({ ok: true, data: { status: "cancelled" } });
  expect(await cancelDispensation(input)).toMatchObject({ ok: false, error: { code: "BUSINESS_RULE" } });
});

it("consulta a fila com pendentes primeiro, filtro e contagem no Postgres", async () => {
  await useClient(clerk, "clerk");
  const prior = await createDispensation({
    prescription: prescription("common", { patient_name: "Paciente da fila" }), items: [{ product_id: glp1, quantity: 1 }],
  });
  if (!prior.ok) throw new Error(prior.error.message);
  await useClient(rt, "pharmacist");
  expect(await finalizeDispensation({ dispensation_id: prior.data.dispensation.id })).toMatchObject({ ok: true });
  await useClient(clerk, "clerk");
  const pending = await createDispensation({
    prescription: { ...notification(), patient_name: "Paciente da fila" }, items: [{ product_id: b1, quantity: 1 }],
  });
  if (!pending.ok) throw new Error(pending.error.message);

  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const url = new URL(String(input));
    const params = url.searchParams;
    expect(url.pathname).toBe("/rest/v1/v_dispensation_rows");
    expect(params.get("status")).toBe("in.(pending,finalized)");
    expect(params.get("search_text")).toBe("ilike.%paciente da fila%");
    expect(params.get("order")).toBe("pending_first.desc,created_at.desc,id.asc");
    expect(params.get("select")).not.toMatch(/cpf|document/);
    expect(new Headers(init?.headers).get("prefer")).toContain("count=exact");
    const { rows } = await asUser(db, rt, () => db.query<DispensationRow>(
      `select id,status,created_at,created_by_name,finalized_at,finalized_by_name,
        patient_name,prescriber,prescription_kind,items
       from public.v_dispensation_rows
       where status in ('pending','finalized') and search_text ilike $1
       order by pending_first desc, created_at desc, id limit $2 offset $3`,
      ["%paciente da fila%", Number(params.get("limit")), Number(params.get("offset"))],
    ));
    return new Response(JSON.stringify(rows), {
      headers: { "content-type": "application/json", "content-range": `0-${rows.length - 1}/${rows.length}` },
    });
  });
  const client = createClient<Database>("https://supabase.example.test", "test-key", {
    global: { fetch }, auth: { persistSession: false, autoRefreshToken: false },
  });
  const page = await fetchDispensationPage(client, {
    page: 1, pageSize: 10, sort: [], q: "Paciente da fila", status: ["pending", "finalized"],
  });
  expect(page.total).toBe(2);
  expect(page.rows.map(({ status }) => status)).toEqual(["pending", "finalized"]);
  expect(page.rows[0].items).toEqual([{ product_name: "Clonazepam", lot_number: expect.any(String), quantity: 1 }]);
});
