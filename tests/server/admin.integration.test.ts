import type { PGlite } from "@electric-sql/pglite";
import { createClient } from "@supabase/supabase-js";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import type { Database } from "@/lib/contracts";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listAudit } from "@/server/actions/audit";
import { inviteUser, listUsers, updateUser } from "@/server/actions/users";
import { createSupabaseAdminClient } from "@/server/supabase-admin";
import { asUser, createTestDb, createUser } from "../db/harness";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));
vi.mock("@/server/supabase-admin", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/supabase-admin")>();
  return { createSupabaseAdminClient: vi.fn(actual.createSupabaseAdminClient) };
});

let db: PGlite;
let admin: string;
let clerk: string;
let productId: string;
let today: string;

beforeAll(async () => {
  db = await createTestDb();
  admin = await createUser(db, "admin", "Gerente");
  clerk = await createUser(db, "clerk", "Ana Conceição");
  const { rows: [seed] } = await asUser(db, admin, () => db.query<{ id: string; today: string }>(
    "insert into products (name) values ('Álcool teste') returning id, app_today()::text as today",
  ));
  ({ id: productId, today } = seed);
});

afterAll(async () => { await db?.close(); });
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.mocked(createSupabaseAdminClient).mockClear();
});

function json(data: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });
}

function useClient(user: string) {
  const auth = { getUser: vi.fn(async () => ({ data: { user: { id: user } }, error: null })) };
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const url = new URL(String(input));
    const params = url.searchParams;
    try {
      return await asUser(db, user, async () => {
        switch (url.pathname) {
          case "/rest/v1/rpc/current_app_role": {
            const { rows: [row] } = await db.query<{ role: string }>("select current_app_role() as role");
            return json(row.role);
          }
          case "/rest/v1/v_audit_rows": {
            expect(params.get("table_name")).toBe("in.(products)");
            expect(params.get("action")).toBe("in.(INSERT)");
            expect(params.get("changed_by")).toBe(`eq.${admin}`);
            expect(params.get("record_id")).toBe(`eq.${productId}`);
            expect(params.getAll("changed_at")).toEqual([`gte.${today}T00:00:00-03:00`, `lte.${today}T23:59:59.999999-03:00`]);
            expect(params.get("search_text")).toBe("ilike.%alcool%");
            expect(params.get("select")).not.toContain("search_text");
            expect(params.get("order")).toBe("changed_at.desc,id.desc");
            expect(params.get("limit")).toBe("10");
            expect(params.get("offset")).toBe("0");
            expect(new Headers(init?.headers).get("prefer")).toContain("count=exact");
            const { rows } = await db.query(
              `select id,table_name,record_id,action,changed_at,changed_by,changed_by_name,changed_fields,old_data,new_data
                 from v_audit_rows where table_name = 'products' and action = 'INSERT'
                 and changed_by = $1 and record_id = $2 and (changed_at at time zone 'America/Bahia')::date = $3::date
                 and search_text ilike $4 order by changed_at desc, id desc limit 10`,
              [admin, productId, today, "%alcool%"],
            );
            return json(rows, 200, { "content-range": "0-0/1" });
          }
          case "/rest/v1/v_user_rows": {
            expect(params.get("role")).toBe("in.(clerk)");
            expect(params.get("active")).toBe("eq.true");
            expect(params.get("search_text")).toBe("ilike.%conceicao%");
            expect(params.get("order")).toBe("full_name.asc,id.asc");
            const { rows } = await db.query(
              `select id,full_name,email,role,active,crf_number,crf_uf,created_at,updated_at from v_user_rows
                 where role = 'clerk' and active and search_text ilike $1`, ["%conceicao%"],
            );
            return json(rows, 200, { "content-range": "0-0/1" });
          }
          case "/rest/v1/profiles": {
            const body = JSON.parse(String(init?.body));
            if (init?.method === "PATCH") {
              const { rows } = await db.query("update profiles set role = $1 where id = $2 returning *", [
                body.role, params.get("id")?.slice(3),
              ]);
              return json(rows);
            }
            expect(init?.method).toBe("POST");
            const { rows } = await db.query(
              "insert into profiles (id,email,full_name,role,crf_number,crf_uf) values ($1,$2,$3,$4,$5,$6) returning *",
              [body.id, body.email, body.full_name, body.role, body.crf_number ?? null, body.crf_uf ?? null],
            );
            return json(rows[0], 201);
          }
          default:
            throw new Error(`Requisição inesperada: ${url.pathname}`);
        }
      });
    } catch (error) {
      const dbError = error as { code?: string; message: string };
      if (!dbError.code) throw error;
      return json({ code: dbError.code, message: dbError.message }, 400);
    }
  });
  const client = createClient<Database>("https://supabase.example.test", "test-key", {
    global: { fetch }, auth: { persistSession: false, autoRefreshToken: false },
  });
  vi.spyOn(client.auth, "getUser").mockImplementation(auth.getUser as never);
  vi.mocked(createSupabaseServerClient).mockResolvedValue(client);
  return fetch;
}

it("pagina a auditoria do gerente, com filtros e busca sem acento", async () => {
  useClient(admin);
  expect(await listAudit({
    tables: ["products"], actions: ["INSERT"], changed_by: admin, record_id: productId,
    from: today, to: today, q: "Álcool", pageSize: 10,
  })).toMatchObject({
    ok: true, data: { total: 1, page: 1, pageSize: 10, rows: [{ record_id: productId, changed_by_name: "Gerente" }] },
  });
});

it("lista usuários do gerente com filtros de papel, status e busca", async () => {
  useClient(admin);
  expect(await listUsers({ roles: ["clerk"], active: true, q: "Conceição" })).toMatchObject({
    ok: true, data: { total: 1, rows: [{ id: clerk, full_name: "Ana Conceição", role: "clerk" }] },
  });
});

const invite = { email: "farmaceutico@example.test", full_name: "Farmacêutico de teste", role: "pharmacist", crf_number: "12345", crf_uf: "ba" };

it("retorna FORBIDDEN ao balconista antes de consultar as views ou chamar o Auth Admin", async () => {
  const fetch = useClient(clerk);
  const results = [
    await listAudit({}), await listUsers({}), await inviteUser(invite), await updateUser({ id: clerk, role: "admin" }),
  ];
  for (const result of results) expect(result).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  expect(fetch.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual(
    Array(4).fill("/rest/v1/rpc/current_app_role"),
  );
  expect(createSupabaseAdminClient).not.toHaveBeenCalled();
});

it("repassa a regra do banco ao tentar rebaixar o último gerente", async () => {
  useClient(admin);
  expect(await updateUser({ id: admin, role: "clerk" })).toMatchObject({
    ok: false, error: { code: "BUSINESS_RULE", message: "Não é possível rebaixar ou desativar o último gerente ativo." },
  });
});

it("informa que a chave está ausente sem tentar criar o perfil", async () => {
  vi.stubEnv("SUPABASE_SECRET_KEY", undefined);
  vi.spyOn(console, "error").mockImplementation(() => {});
  const fetch = useClient(admin);
  expect(await inviteUser(invite)).toEqual({
    ok: false, error: { code: "INTERNAL", message: "Convite indisponível: configure a chave secreta do Supabase no servidor." },
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

function mockInvitedUser(options: { failDelete?: boolean } = {}) {
  const id = crypto.randomUUID();
  const inviteUserByEmail = vi.fn(async (email: string, { data }: { data: Record<string, unknown> }) => {
    await db.query("insert into auth.users (id,email) values ($1,$2)", [id, email]);
    return { data: { user: { id, user_metadata: data } }, error: null };
  });
  const deleteUser = vi.fn(async (userId: string) => {
    if (options.failDelete) return { error: { code: "unexpected_failure" } };
    await db.query("delete from auth.users where id = $1", [userId]);
    return { error: null };
  });
  vi.mocked(createSupabaseAdminClient).mockReturnValueOnce({ auth: { admin: { inviteUserByEmail, deleteUser } } } as never);
  return { id, inviteUserByEmail, deleteUser };
}

it("envia o convite pelo Auth e insere o perfil com os dados do contrato", async () => {
  useClient(admin);
  const auth = mockInvitedUser();
  expect(await inviteUser(invite)).toMatchObject({
    ok: true, data: { ...invite, id: auth.id, crf_uf: "BA", active: true },
  });
  expect(auth.inviteUserByEmail).toHaveBeenCalledWith(invite.email, {
    data: { erp_invite_attempt: expect.any(String) },
  });
  expect(auth.deleteUser).not.toHaveBeenCalled();
});

it("preserva a conta não confirmada que já existia no Auth", async () => {
  const fetch = useClient(admin);
  const id = crypto.randomUUID();
  const email = "pendente@example.test";
  await db.query("insert into auth.users (id,email) values ($1,$2)", [id, email]);
  const deleteUser = vi.fn();
  vi.mocked(createSupabaseAdminClient).mockReturnValueOnce({
    auth: { admin: { inviteUserByEmail: vi.fn().mockResolvedValue({ data: { user: { id, user_metadata: {} } }, error: null }), deleteUser } },
  } as never);
  expect(await inviteUser({ ...invite, email })).toMatchObject({
    ok: false, error: { code: "CONFLICT" },
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(deleteUser).not.toHaveBeenCalled();
  expect((await db.query("select id from auth.users where id = $1", [id])).rows).toEqual([{ id }]);
});

it("remove o usuário recém-criado no Auth se a inserção do perfil falhar", async () => {
  useClient(admin);
  const duplicate = mockInvitedUser();
  expect(await inviteUser({ ...invite, email: "gerente@test.local" })).toMatchObject({
    ok: false, error: { code: "CONFLICT" },
  });
  expect(duplicate.deleteUser).toHaveBeenCalledExactlyOnceWith(duplicate.id);
  expect((await db.query("select id from auth.users where id = $1", [duplicate.id])).rows).toEqual([]);
});

it("informa quando a compensação do convite falha", async () => {
  useClient(admin);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const duplicate = mockInvitedUser({ failDelete: true });
  expect(await inviteUser({ ...invite, email: "gerente@test.local" })).toMatchObject({
    ok: false, error: { code: "INTERNAL", message: "Não foi possível concluir nem desfazer o convite. Contate o suporte." },
  });
  expect(duplicate.deleteUser).toHaveBeenCalledExactlyOnceWith(duplicate.id);
  expect(log).toHaveBeenCalledWith("Falha ao desfazer convite no Supabase Auth.", { userId: duplicate.id });
});
