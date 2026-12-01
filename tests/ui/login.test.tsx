import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, SessionInfo } from "@/lib/contracts";

const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
let searchParams = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => searchParams,
}));

const callAction = vi.fn<(name: string, input?: unknown) => Promise<ActionResult<unknown>>>();
vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => callAction(name, input),
  isMocked: () => false,
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const { LoginForm } = await import("@/components/auth/login-form");
const { UserMenu } = await import("@/components/shell/user-menu");
const { toast } = await import("sonner");

const SESSION: SessionInfo = {
  user_id: "00000000-0000-4000-8000-000000000002",
  email: "paulo@farmaciabrito.dev",
  profile: {
    id: "00000000-0000-4000-8000-000000000002",
    full_name: "Dr. Paulo RT",
    role: "pharmacist",
    crf_number: "12345",
    crf_uf: "BA",
    active: true,
  },
};

function renderWithClient(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { client, ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>) };
}

beforeEach(() => {
  callAction.mockReset();
  router.replace.mockReset();
  router.refresh.mockReset();
  vi.mocked(toast.error).mockReset();
  searchParams = new URLSearchParams();
});
afterEach(cleanup);

describe("/login", () => {
  it("valida no cliente com mensagens pt-BR do contrato e não chama a action", async () => {
    const user = userEvent.setup();
    renderWithClient(<LoginForm />);

    await user.type(screen.getByLabelText("E-mail"), "ana");
    await user.type(screen.getByLabelText("Senha"), "123");
    await user.click(screen.getByRole("button", { name: "Entrar" }));

    expect(await screen.findByText("Informe um e-mail válido")).toBeInTheDocument();
    expect(screen.getByText("A senha tem no mínimo 8 caracteres")).toBeInTheDocument();
    expect(screen.getByLabelText("E-mail")).toHaveAttribute("aria-invalid", "true");
    expect(callAction).not.toHaveBeenCalled();
    // Fora do modo mock explícito não há dica de conta/senha de demonstração.
    expect(screen.queryByText(/farmacia123/)).not.toBeInTheDocument();
  });

  it("credenciais erradas: alerta genérico, foco na senha e sem redirecionar", async () => {
    const user = userEvent.setup();
    callAction.mockResolvedValue({ ok: false, error: { code: "UNAUTHENTICATED", message: "E-mail ou senha incorretos" } });
    renderWithClient(<LoginForm />);

    await user.type(screen.getByLabelText("E-mail"), "ana@farmaciabrito.dev");
    await user.type(screen.getByLabelText("Senha"), "senhaerrada");
    await user.click(screen.getByRole("button", { name: "Entrar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("E-mail ou senha incorretos");
    expect(callAction).toHaveBeenCalledWith("auth.signIn", { email: "ana@farmaciabrito.dev", password: "senhaerrada" });
    await waitFor(() => expect(screen.getByLabelText("Senha")).toHaveFocus());
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("sucesso vai para o ?next= interno", async () => {
    const user = userEvent.setup();
    searchParams = new URLSearchParams({ next: "/estoque/lotes?status=expired" });
    callAction.mockResolvedValue({ ok: true, data: SESSION });
    renderWithClient(<LoginForm />);

    await user.type(screen.getByLabelText("E-mail"), "paulo@farmaciabrito.dev");
    await user.type(screen.getByLabelText("Senha"), "farmacia123{Enter}");

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/estoque/lotes?status=expired"));
    expect(router.refresh).toHaveBeenCalled();
  });

  it.each(["//evil.com", "https://evil.com", "/\\evil.com"])("next externo %s cai em /", async (next) => {
    const user = userEvent.setup();
    searchParams = new URLSearchParams({ next });
    callAction.mockResolvedValue({ ok: true, data: SESSION });
    renderWithClient(<LoginForm />);

    await user.type(screen.getByLabelText("E-mail"), "paulo@farmaciabrito.dev");
    await user.type(screen.getByLabelText("Senha"), "farmacia123{Enter}");

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  });

  it("mostrar/ocultar senha alterna o tipo do campo", async () => {
    const user = userEvent.setup();
    renderWithClient(<LoginForm />);
    const password = screen.getByLabelText("Senha");
    expect(password).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(password).toHaveAttribute("type", "text");
  });
});

describe("Menu do usuário", () => {
  it("mostra nome, perfil e CRF; Esc fecha e devolve o foco", async () => {
    const user = userEvent.setup();
    callAction.mockResolvedValue({ ok: true, data: SESSION });
    renderWithClient(<UserMenu />);

    const trigger = await screen.findByRole("button", { name: /Menu do usuário: Dr\. Paulo RT, Farmacêutico RT/ });
    await user.click(trigger);
    const menu = screen.getByRole("menu", { name: "Conta" });
    expect(within(menu).getByText("paulo@farmaciabrito.dev")).toBeInTheDocument();
    expect(within(menu).getByText(/CRF-BA 12345/)).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Sair" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("Sair encerra a sessão, limpa o cache e vai para /login", async () => {
    const user = userEvent.setup();
    callAction.mockImplementation(async (name) =>
      name === "auth.getSession" ? { ok: true, data: SESSION } : { ok: true, data: null },
    );
    const { client } = renderWithClient(<UserMenu />);
    client.setQueryData(["dashboard", "summary"], { stock_value: 1 });

    await user.click(await screen.findByRole("button", { name: /Menu do usuário/ }));
    await user.click(screen.getByRole("menuitem", { name: "Sair" }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
    expect(callAction).toHaveBeenCalledWith("auth.signOut", undefined);
    expect(client.getQueryData(["dashboard", "summary"])).toBeUndefined();
  });

  it("falha ao sair mostra toast pt-BR e continua logado", async () => {
    const user = userEvent.setup();
    callAction.mockImplementation(async (name) =>
      name === "auth.getSession"
        ? { ok: true, data: SESSION }
        : { ok: false, error: { code: "INTERNAL", message: "Não foi possível encerrar a sessão." } },
    );
    renderWithClient(<UserMenu />);

    await user.click(await screen.findByRole("button", { name: /Menu do usuário/ }));
    await user.click(screen.getByRole("menuitem", { name: "Sair" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Não foi possível encerrar a sessão."));
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("menuitem", { name: "Sair" })).toBeEnabled();
  });
});
