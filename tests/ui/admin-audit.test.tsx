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

const { MOCK_AUDIT_ROWS, MOCK_USER_ROWS, mockListAudit, resetAdminMocks } = await import("@/lib/ui/mocks/admin");
const { resetMockSession, setMockRole } = await import("@/lib/ui/mocks/actions");
const AuditoriaPage = (await import("@/app/(app)/configuracoes/auditoria/page")).default;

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
  data: { rows: [...MOCK_AUDIT_ROWS], total: MOCK_AUDIT_ROWS.length, page: 1, pageSize: 50 },
};

function defaultAction(name: string): Promise<ActionResult<unknown>> {
  if (name === "auth.getSession") return Promise.resolve(sessionResult("admin"));
  if (name === "audit.list") return Promise.resolve(listResult);
  return Promise.resolve({ ok: false, error: { code: "INTERNAL", message: `Action inesperada: ${name}` } });
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <LazyMotion features={domAnimation}>{children}</LazyMotion>
    </QueryClientProvider>
  );
  return render(<AuditoriaPage />, { wrapper });
}

beforeEach(() => {
  callAction.mockReset();
  callAction.mockImplementation(defaultAction);
  resetAdminMocks();
  resetMockSession();
});
afterEach(cleanup);

describe("Auditoria", { timeout: 15_000 }, () => {
  it("abre o detalhe com antes × depois e destaca os campos alterados", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("CPF do transmissor");

    const row = screen.getByText("CPF do transmissor").closest("tr");
    expect(row).not.toBeNull();
    await user.click(row!);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Antes")).toBeInTheDocument();
    expect(within(dialog).getByText("Depois")).toBeInTheDocument();
    expect(within(dialog).getByText("12345678901")).toBeInTheDocument();

    const field = dialog.querySelector('[data-field="sngpc_transmitter_cpf"]');
    expect(field).toHaveAttribute("data-changed", "true");
    expect(field).toHaveTextContent("CPF do transmissor");
  });

  it("formata preço em BRL e mantém os demais campos sem destaque", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Preço de venda");

    await user.click(screen.getByText("Preço de venda"));
    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).getByText("R$ 32,90")).toBeInTheDocument();
    expect(within(dialog).getByText("R$ 34,50")).toBeInTheDocument();
    expect(dialog.querySelector('[data-field="sale_price"]')).toHaveAttribute("data-changed", "true");
    expect(dialog.querySelector('[data-field="name"]')).toHaveAttribute("data-changed", "false");
  });

  it("filtros de tabela, ação e período vão para a action", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("CPF do transmissor");

    await user.selectOptions(screen.getByLabelText("Tabela"), "products");
    await waitFor(() =>
      expect(callAction).toHaveBeenCalledWith("audit.list", expect.objectContaining({ tables: ["products"], page: 1 })),
    );

    await user.selectOptions(screen.getByLabelText("Ação"), "UPDATE");
    await waitFor(() =>
      expect(callAction).toHaveBeenCalledWith(
        "audit.list",
        expect.objectContaining({ tables: ["products"], actions: ["UPDATE"] }),
      ),
    );

    await user.type(screen.getByLabelText("Data inicial"), "01112026");
    await user.type(screen.getByLabelText("Data final"), "30112026");
    await waitFor(() =>
      expect(callAction).toHaveBeenCalledWith(
        "audit.list",
        expect.objectContaining({ from: "2026-11-01", to: "2026-11-30" }),
      ),
    );
  });

  it("não-admin vê acesso restrito e a auditoria não é consultada", async () => {
    callAction.mockImplementation(async (name) =>
      name === "auth.getSession" ? sessionResult("pharmacist") : defaultAction(name),
    );
    renderPage();

    expect(await screen.findByText("Acesso restrito ao gerente")).toBeInTheDocument();
    expect(callAction).not.toHaveBeenCalledWith("audit.list", expect.anything());
  });

  it("mock de auditoria é só admin e filtra tabela, busca e período", async () => {
    setMockRole("clerk");
    expect(await mockListAudit({ page: 1, pageSize: 50, sort: [] })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });

    resetMockSession();
    const products = await mockListAudit({ page: 1, pageSize: 50, sort: [], tables: ["products"] });
    expect(products.ok && products.data.rows.every((row) => row.table_name === "products")).toBe(true);

    const search = await mockListAudit({ page: 1, pageSize: 50, sort: [], q: "Rivotril" });
    expect(search.ok && search.data.rows).toHaveLength(1);

    const period = await mockListAudit({ page: 1, pageSize: 50, sort: [], from: "2026-12-01", to: "2026-12-02" });
    expect(period.ok && period.data.rows.every((row) => row.changed_at.slice(0, 10) >= "2026-12-01")).toBe(true);
  });
});
