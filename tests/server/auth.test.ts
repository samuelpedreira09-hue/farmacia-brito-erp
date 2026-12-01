import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createServerClient } from "@supabase/ssr";
import { getSession, signIn, signOut } from "@/server/actions/auth";
import { proxy } from "@/proxy";

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));
vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn() }));

const user = { id: "user", email: "usuario@example.test" };
const profile = { id: user.id, full_name: "Usuário", role: "clerk", active: true, crf_number: null, crf_uf: null };

function fakeClient() {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: profile, error: null }),
  };
  const client = {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user }, error: null }),
      signInWithPassword: vi.fn().mockResolvedValue({ data: { user }, error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
    from: vi.fn(() => query),
  };
  vi.mocked(createSupabaseServerClient).mockResolvedValue(client as never);
  vi.mocked(createServerClient).mockReturnValue(client as never);
  return { client, query };
}

const credentials = { email: user.email, password: "test-password" };
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("Actions de autenticação", () => {
  it("valida as credenciais antes de consultar Supabase", async () => {
    expect(await signIn({ email: "inválido", password: "curta" })).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    expect(createSupabaseServerClient).not.toHaveBeenCalled();
  });

  it("retorna o perfil ativo e usa mensagem única na falha", async () => {
    const { client } = fakeClient();
    expect(await signIn(credentials)).toEqual({ ok: true, data: { user_id: user.id, email: user.email, profile } });
    client.auth.signInWithPassword.mockResolvedValueOnce({ data: { user: null }, error: { message: "motivo interno" } });
    expect(await signIn(credentials)).toEqual({
      ok: false, error: { code: "UNAUTHENTICATED", message: "E-mail ou senha incorretos" },
    });
  });

  it("rejeita o perfil inativo e encerra a sessão local", async () => {
    const { client, query } = fakeClient();
    query.maybeSingle.mockResolvedValue({ data: { ...profile, active: false }, error: null });
    expect(await getSession()).toEqual({ ok: true, data: null });
    expect(await signIn(credentials)).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(client.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(await signOut()).toEqual({ ok: true, data: null });
  });
});

describe("Proxy de sessão", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  });

  it("preserva a rota e a busca ao redirecionar sem sessão", async () => {
    const { client } = fakeClient();
    client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const response = await proxy(new NextRequest("https://app.example.test/estoque/lotes?page=2"));
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/estoque/lotes?page=2");
  });

  it("libera login sem sessão e assets sem consultar a sessão", async () => {
    const { client } = fakeClient();
    client.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await proxy(new NextRequest("https://app.example.test/login"))).headers.has("location")).toBe(false);
    expect((await proxy(new NextRequest("https://app.example.test/_next/static/app.js"))).headers.has("location")).toBe(false);
    expect(client.auth.getUser).toHaveBeenCalledTimes(1);
  });

  it("redireciona o perfil ativo em /login e conserva cookies renovados", async () => {
    const { client } = fakeClient();
    client.auth.getUser.mockImplementationOnce(async () => {
      const options = vi.mocked(createServerClient).mock.calls[0][2];
      await options.cookies.setAll?.([{ name: "refreshed", value: "test", options: { path: "/" } }], {
        "Cache-Control": "private, no-store",
      });
      return { data: { user }, error: null };
    });
    const response = await proxy(new NextRequest("https://app.example.test/login?next=//external.example"));
    expect(response.headers.get("location")).toBe("https://app.example.test/");
    expect(response.cookies.get("refreshed")?.value).toBe("test");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
});
