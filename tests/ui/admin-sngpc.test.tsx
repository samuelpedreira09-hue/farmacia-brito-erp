import { cleanup, render, screen, waitFor } from "@testing-library/react";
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

const { MOCK_USER_ROWS, mockGetSngpcSettings, mockUpdateSngpcSettings, resetAdminMocks } = await import(
  "@/lib/ui/mocks/admin"
);
const { resetMockSession, setMockRole } = await import("@/lib/ui/mocks/actions");
const SngpcPage = (await import("@/app/(app)/configuracoes/sngpc/page")).default;

const CURRENT = {
  pharmacy_cnpj: "12345678000199",
  transmitter_cpf: null,
  document_codes: {},
  missing: ["CPF do transmissor"],
};
const SAVED = {
  pharmacy_cnpj: "12345678000199",
  transmitter_cpf: "12345678901",
  document_codes: { rg: "2" },
  missing: [],
};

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

function defaultAction(name: string): Promise<ActionResult<unknown>> {
  if (name === "auth.getSession") return Promise.resolve(sessionResult("admin"));
  if (name === "sngpc.getSettings") return Promise.resolve({ ok: true, data: CURRENT });
  if (name === "sngpc.updateSettings") return Promise.resolve({ ok: true, data: SAVED });
  return Promise.resolve({ ok: false, error: { code: "INTERNAL", message: `Action inesperada: ${name}` } });
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <LazyMotion features={domAnimation}>{children}</LazyMotion>
    </QueryClientProvider>
  );
  return render(<SngpcPage />, { wrapper });
}

beforeEach(() => {
  callAction.mockReset();
  callAction.mockImplementation(defaultAction);
  resetAdminMocks();
  resetMockSession();
});
afterEach(cleanup);

describe("Configurações do SNGPC", { timeout: 15_000 }, () => {
  it("CPF com menos de 11 dígitos é recusado em pt-BR antes de chamar o servidor", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(await screen.findByLabelText("CPF do transmissor"), "123");
    await user.click(screen.getByRole("button", { name: "Salvar configurações" }));

    expect(await screen.findByText("CPF do transmissor deve ter 11 dígitos")).toBeInTheDocument();
    expect(callAction).not.toHaveBeenCalledWith("sngpc.updateSettings", expect.anything());
  });

  it("carrega os valores atuais e mostra as pendências para gerar o XML", async () => {
    callAction.mockImplementation(async (name) => {
      if (name === "sngpc.getSettings") {
        return {
          ok: true,
          data: {
            ...CURRENT,
            transmitter_cpf: "12345678901",
            document_codes: { rg: "2" },
            missing: ["Código do documento CPF"],
          },
        };
      }
      return defaultAction(name);
    });
    renderPage();

    await waitFor(() => expect(screen.getByLabelText("CPF do transmissor")).toHaveValue("12345678901"));
    expect(screen.getByLabelText("RG (carteira de identidade)")).toHaveValue("2");
    expect(await screen.findByText("Pendências para gerar o XML")).toBeInTheDocument();
    expect(screen.getByText("Código do documento CPF")).toBeInTheDocument();
  });

  it("salva o CPF e os códigos preenchidos, ignorando os vazios", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.type(await screen.findByLabelText("CPF do transmissor"), "12345678901");
    await user.type(screen.getByLabelText("RG (carteira de identidade)"), "2");
    await user.click(screen.getByRole("button", { name: "Salvar configurações" }));

    await waitFor(() =>
      expect(callAction).toHaveBeenCalledWith("sngpc.updateSettings", {
        transmitter_cpf: "12345678901",
        document_codes: { rg: "2" },
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Configurações do SNGPC salvas.");
  });

  it("erro BUSINESS_RULE do servidor aparece em pt-BR", async () => {
    const user = userEvent.setup();
    callAction.mockImplementation(async (name) => {
      if (name === "sngpc.updateSettings") {
        return {
          ok: false,
          error: { code: "BUSINESS_RULE", message: "O CPF do transmissor deve ser o do farmacêutico responsável técnico." },
        };
      }
      return defaultAction(name);
    });
    renderPage();

    await user.type(await screen.findByLabelText("CPF do transmissor"), "12345678901");
    await user.click(screen.getByRole("button", { name: "Salvar configurações" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "O CPF do transmissor deve ser o do farmacêutico responsável técnico.",
    );
  });

  it("não-admin vê acesso restrito e o formulário não aparece", async () => {
    callAction.mockImplementation(async (name) =>
      name === "auth.getSession" ? sessionResult("pharmacist") : defaultAction(name),
    );
    renderPage();

    expect(await screen.findByText("Acesso restrito ao gerente")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Salvar configurações" })).not.toBeInTheDocument();
  });

  it("mock valida o contrato e só admin altera as configurações", async () => {
    resetAdminMocks();
    expect(await mockGetSngpcSettings()).toMatchObject({
      ok: true,
      data: {
        pharmacy_cnpj: "12345678000199",
        transmitter_cpf: null,
        document_codes: {},
        missing: expect.arrayContaining(["CPF do transmissor", "Código do documento RG (carteira de identidade)"]),
      },
    });
    expect(await mockUpdateSngpcSettings({})).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", message: "Informe o CPF do transmissor ou ao menos um código de documento." },
    });
    expect(await mockUpdateSngpcSettings({ transmitter_cpf: "123" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { transmitter_cpf: ["CPF do transmissor deve ter 11 dígitos"] } },
    });
    expect(await mockUpdateSngpcSettings({ transmitter_cpf: "12345678901", document_codes: { rg: "2" } })).toMatchObject({
      ok: true,
      data: { transmitter_cpf: "12345678901", document_codes: { rg: "2" } },
    });

    setMockRole("clerk");
    expect(await mockUpdateSngpcSettings({ transmitter_cpf: "12345678901" })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
    resetMockSession();
  });
});
