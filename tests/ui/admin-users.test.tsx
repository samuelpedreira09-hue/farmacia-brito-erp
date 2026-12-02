import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, domAnimation } from "motion/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, AppRole } from "@/lib/contracts";

const callAction = vi.fn<(name: string, input?: unknown) => Promise<ActionResult<unknown>>>();
vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => callAction(name, input),
  isMocked: () => false,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { MOCK_USER_ROWS, getMockUsers, mockInviteUser, mockUpdateUser, resetAdminMocks } = await import(
  "@/lib/ui/mocks/admin"
);
const UsuariosPage = (await import("@/app/(app)/configuracoes/usuarios/page")).default;

function sessionResult(role: AppRole) {
  const user = MOCK_USER_ROWS[0]!;
  return {
    ok: true as const,
    data: {
      user_id: user.id,
      email: `${role}@farmaciabrito.dev`,
      profile: { id: user.id, full_name: "Usuário de teste", role, crf_number: null, crf_uf: null, active: true },
    },
  };
}

const listResult = {
  ok: true as const,
  data: { rows: [...MOCK_USER_ROWS], total: MOCK_USER_ROWS.length, page: 1, pageSize: 25 },
};

function defaultAction(name: string, input?: unknown): Promise<ActionResult<unknown>> {
  if (name === "auth.getSession") return Promise.resolve(sessionResult("admin"));
  if (name === "users.list") return Promise.resolve(listResult);
  if (name === "users.invite") {
    const data = input as { email: string; full_name: string; role: AppRole };
    return Promise.resolve({
      ok: true,
      data: { ...MOCK_USER_ROWS[4]!, email: data.email, full_name: data.full_name, role: data.role },
    });
  }
  return Promise.resolve({ ok: false, error: { code: "INTERNAL", message: `Action inesperada: ${name}` } });
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <LazyMotion features={domAnimation}>{children}</LazyMotion>
    </QueryClientProvider>
  );
  return render(<UsuariosPage />, { wrapper });
}

beforeEach(() => {
  callAction.mockReset();
  callAction.mockImplementation(defaultAction);
  resetAdminMocks();
});
afterEach(cleanup);

describe("Usuários e permissões", { timeout: 15_000 }, () => {
  it("convite de farmacêutico RT exige CRF e UF antes de chamar o servidor", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Ana Gerente");

    await user.click(screen.getByRole("button", { name: "Convidar usuário" }));
    const dialog = await screen.findByRole("dialog");

    await user.type(within(dialog).getByLabelText(/Nome completo/), "Dra. Nova RT");
    await user.type(within(dialog).getByLabelText(/^E-mail/), "nova.rt@farmaciabrito.dev");
    await user.selectOptions(within(dialog).getByLabelText(/^Papel/), "pharmacist");
    await user.click(within(dialog).getByRole("button", { name: "Enviar convite" }));

    expect(await within(dialog).findByText("Farmacêutico RT exige CRF e UF")).toBeInTheDocument();
    expect(callAction).not.toHaveBeenCalledWith("users.invite", expect.anything());

    await user.type(within(dialog).getByLabelText(/^Número do CRF/), "12345");
    await user.type(within(dialog).getByLabelText(/^UF do CRF/), "BA");
    await user.click(within(dialog).getByRole("button", { name: "Enviar convite" }));

    await waitFor(() =>
      expect(callAction).toHaveBeenCalledWith(
        "users.invite",
        expect.objectContaining({ email: "nova.rt@farmaciabrito.dev", role: "pharmacist", crf_number: "12345", crf_uf: "BA" }),
      ),
    );
  });

  it("mostra a mensagem do banco ao tentar rebaixar o último gerente", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Ana Gerente");
    const ana = MOCK_USER_ROWS.find((row) => row.full_name === "Ana Gerente")!;

    callAction.mockImplementation(async (name, input) => {
      if (name === "users.update") {
        return { ok: false, error: { code: "BUSINESS_RULE", message: "Não é possível rebaixar ou desativar o último gerente ativo." } };
      }
      return defaultAction(name, input);
    });

    await user.click(screen.getByText("Ana Gerente"));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText(/^Papel/), "clerk");
    await user.click(within(dialog).getByRole("button", { name: "Salvar alterações" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Não é possível rebaixar ou desativar o último gerente ativo.",
    );
    expect(callAction).toHaveBeenCalledWith("users.update", expect.objectContaining({ id: ana.id, role: "clerk" }));
  });

  it("filtro por papel consulta o servidor com roles e volta à página 1", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Ana Gerente");

    await user.selectOptions(screen.getByLabelText("Papel"), "pharmacist");
    await waitFor(() =>
      expect(callAction).toHaveBeenCalledWith("users.list", expect.objectContaining({ roles: ["pharmacist"], page: 1 })),
    );
  });

  it("não-admin vê acesso restrito e a lista não é consultada", async () => {
    callAction.mockImplementation(async (name, input) =>
      name === "auth.getSession" ? sessionResult("clerk") : defaultAction(name, input),
    );
    renderPage();

    expect(await screen.findByText("Acesso restrito ao gerente")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Convidar usuário" })).not.toBeInTheDocument();
    expect(callAction).not.toHaveBeenCalledWith("users.list", expect.anything());
  });

  it("mocks espelham o banco: CRF obrigatório e trava do último gerente", async () => {
    resetAdminMocks();
    const missing = await mockInviteUser({ email: "sem.crf@farmaciabrito.dev", full_name: "Dra. Sem CRF", role: "pharmacist" });
    expect(missing).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { crf_number: ["Farmacêutico RT exige CRF e UF"] } },
    });

    const ana = getMockUsers().find((row) => row.full_name === "Ana Gerente")!;
    const demote = await mockUpdateUser({ id: ana.id, role: "clerk" });
    expect(demote).toMatchObject({
      ok: false,
      error: { code: "BUSINESS_RULE", message: "Não é possível rebaixar ou desativar o último gerente ativo." },
    });

    const rename = await mockUpdateUser({ id: ana.id, full_name: "Ana Gerente Silva" });
    expect(rename).toMatchObject({ ok: true, data: { full_name: "Ana Gerente Silva" } });
  });
});
