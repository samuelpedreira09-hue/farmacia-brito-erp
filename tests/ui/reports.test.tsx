import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, domAnimation } from "motion/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/lib/contracts";
import { MOCK_ABC_ROWS, MOCK_PURCHASE_ROWS, mockReportAbc, mockReportPurchaseSuggestion } from "@/lib/ui/mocks/reports";

const callAction = vi.fn<(name: string, input?: unknown) => Promise<ActionResult<unknown>>>();

vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => callAction(name, input),
  isMocked: () => false,
}));

let searchParams = new URLSearchParams();
const router = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/relatorios",
  useSearchParams: () => searchParams,
}));

const { ReportsView } = await import("@/components/reports/reports-view");

const percent = (value: number) =>
  `${(value * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

function renderReports() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <LazyMotion features={domAnimation}>{children}</LazyMotion>
    </QueryClientProvider>
  );
  return { client, ...render(<ReportsView />, { wrapper }) };
}

beforeEach(() => {
  callAction.mockReset();
  searchParams = new URLSearchParams();
  router.replace.mockReset();
});
afterEach(cleanup);

describe("Relatórios", { timeout: 15_000 }, () => {
  it("Curva ABC mostra as classes A/B/C, o % acumulado e o Pareto", async () => {
    callAction.mockImplementation(async (name) => {
      if (name === "reports.abc") return { ok: true, data: MOCK_ABC_ROWS };
      return { ok: false, error: { code: "INTERNAL", message: "Action inesperada no teste." } };
    });
    const { container } = renderReports();

    const first = MOCK_ABC_ROWS[0]!;
    expect(await screen.findByText(first.product_name)).toBeInTheDocument();
    expect(callAction).toHaveBeenCalledWith("reports.abc", expect.objectContaining({ from: expect.any(String), to: expect.any(String) }));

    // 10 linhas de agregados + cabeçalho.
    const table = screen.getByRole("table");
    expect(table.querySelectorAll("tbody tr")).toHaveLength(MOCK_ABC_ROWS.length);

    for (const abcClass of ["A", "B", "C"] as const) {
      expect(screen.getAllByText(`Classe ${abcClass}`).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByText(percent(first.cumulative_share)).length).toBeGreaterThan(0);

    await waitFor(() =>
      expect(container.querySelectorAll(".recharts-bar-rectangle")).toHaveLength(MOCK_ABC_ROWS.length),
    );
  });

  it("período inválido mostra o erro e não chama a action", async () => {
    const user = userEvent.setup();
    callAction.mockResolvedValue({ ok: true, data: MOCK_ABC_ROWS });
    renderReports();
    await screen.findByText(MOCK_ABC_ROWS[0]!.product_name);

    callAction.mockClear();
    const from = screen.getByLabelText("De");
    await user.clear(from);
    await user.type(from, "01012027");

    expect(await screen.findByRole("alert")).toHaveTextContent("A data final deve ser igual ou posterior à inicial");
    expect(screen.getByText("Ajuste o período para carregar o relatório.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(callAction).not.toHaveBeenCalled();
  });

  it("Sugestão de compra exporta CSV com BOM e separador ponto e vírgula", async () => {
    const user = userEvent.setup();
    searchParams = new URLSearchParams({ aba: "purchase" });
    callAction.mockResolvedValue({ ok: true, data: MOCK_PURCHASE_ROWS });

    const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:relatorio");
    const revokeObjectURL = vi.fn<(url: string) => void>();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderReports();
    expect(await screen.findByText(MOCK_PURCHASE_ROWS[0]!.product_name)).toBeInTheDocument();
    expect(callAction).toHaveBeenCalledWith("reports.purchaseSuggestion", { cover_days: 30, history_days: 90 });

    await user.click(screen.getByRole("button", { name: "Exportar CSV" }));

    const blob = createObjectURL.mock.calls[0]?.[0] as Blob;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // BOM UTF-8 (EF BB BF). O TextDecoder remove o BOM ao decodificar; por isso conferimos os bytes.
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder().decode(bytes);
    expect(text.split("\r\n")[0]!.split(";")).toHaveLength(7);
    expect(text).toContain("Quantidade sugerida");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:relatorio");
    click.mockRestore();
  });

  it("erro mostra a mensagem em pt-BR e recupera com 'Tentar novamente'", async () => {
    const user = userEvent.setup();
    callAction
      .mockResolvedValueOnce({ ok: false, error: { code: "INTERNAL", message: "Falha ao consultar a curva ABC." } })
      .mockResolvedValueOnce({ ok: true, data: MOCK_ABC_ROWS });
    renderReports();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Falha ao consultar a curva ABC.");

    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await screen.findByText(MOCK_ABC_ROWS[0]!.product_name);
    expect(callAction).toHaveBeenCalledTimes(2);
  });

  it("mocks de reports validam o schema do contrato (falha fechada)", async () => {
    expect(await mockReportAbc({ from: "2026-12-31", to: "2026-12-01" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
    expect(await mockReportPurchaseSuggestion({ cover_days: 0, history_days: 90 })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
    expect(await mockReportAbc({ from: "2026-11-01", to: "2026-12-01" })).toMatchObject({ ok: true });
  });
});
