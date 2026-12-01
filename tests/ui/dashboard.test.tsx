import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, domAnimation } from "motion/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, DashboardSummary } from "@/lib/contracts";

const callAction = vi.fn<(name: string, input?: unknown) => Promise<ActionResult<DashboardSummary>>>();

vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => callAction(name, input),
  isMocked: () => false,
}));

const { DashboardView, DASHBOARD_REFETCH_MS, formatWeekTick } = await import(
  "@/components/dashboard/dashboard-view"
);

const WEEK_STARTS = Array.from({ length: 12 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 10, 30 + 7 * i));
  return d.toISOString().slice(0, 10);
});

const SUMMARY: DashboardSummary = {
  stock_value: 12345.6,
  expiring_30: 4,
  expiring_60: 6,
  expiring_90: 7,
  losses_month_value: 12.4,
  stockouts: 1,
  expiry_timeline: WEEK_STARTS.map((week_start, i) => ({
    week_start,
    lots: (i % 3) + 1,
    units: 10 * (i + 1),
    value: 25.5 * (i + 1),
  })),
  action_today: { expired_to_remove: 3, below_min: 2, controlled_pending: 0 },
  top_idle: [
    { product_id: "p1", product_name: "Losartana 50mg", days_without_sale: 60, balance: 90, value: 567 },
    { product_id: "p2", product_name: "Rivotril 2mg", days_without_sale: 45, balance: 23, value: 418.6 },
  ],
};

function renderDashboard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <LazyMotion features={domAnimation}>{children}</LazyMotion>
    </QueryClientProvider>
  );
  return { client, ...render(<DashboardView />, { wrapper }) };
}

beforeEach(() => {
  callAction.mockReset();
});
afterEach(cleanup);

// Recharts + contagem animada dos KPIs no jsdom passam de 5 s sob carga paralela da suíte (flake visto em 5,4 s).
describe("Dashboard (Visão geral)", { timeout: 15_000 }, () => {
  it("mostra os 6 KPIs, 12 barras de vencimento, Ação hoje e produtos parados", async () => {
    callAction.mockResolvedValue({ ok: true, data: SUMMARY });
    const { container } = renderDashboard();

    await screen.findByRole("table", { name: /Vencimentos por semana/ });
    expect(callAction).toHaveBeenCalledWith("dashboard.getSummary", undefined);

    const kpis = container.querySelectorAll("[data-slot='kpi-card']");
    expect(kpis).toHaveLength(6);
    for (const title of [
      "Valor em estoque",
      "Vencem em 30 dias",
      "Vencem em 60 dias",
      "Vencem em 90 dias",
      "Perdas do mês",
      "Rupturas",
    ]) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    await waitFor(() => expect(screen.getByText(/R\$\s?12\.345,60/)).toBeInTheDocument());

    // 12 barras no SVG e 12 linhas na tabela acessível, com eixo dd/MM.
    await waitFor(() =>
      expect(container.querySelectorAll(".recharts-bar-rectangle")).toHaveLength(12),
    );
    const timeline = screen.getByRole("table", { name: /Vencimentos por semana/ });
    expect(within(timeline).getAllByRole("row")).toHaveLength(13);
    expect(formatWeekTick("2026-12-07")).toBe("07/12");

    const expired = screen.getByRole("link", { name: /Lotes vencidos para retirar/ });
    expect(expired).toHaveAttribute("href", "/estoque/lotes?status=expired");
    expect(screen.getByRole("link", { name: /abaixo do estoque mínimo/ })).toHaveAttribute("href", "/alertas");
    expect(screen.getByRole("link", { name: /Nenhuma dispensação pendente/ })).toHaveAttribute("href", "/controlados");

    expect(screen.getByRole("cell", { name: "Losartana 50mg" })).toBeInTheDocument();
  });

  it("mostra skeletons enquanto carrega", () => {
    callAction.mockReturnValue(new Promise(() => {}));
    const { container } = renderDashboard();

    expect(screen.getAllByLabelText("Carregando indicador")).toHaveLength(6);
    expect(screen.getByLabelText("Carregando gráfico de vencimentos")).toBeInTheDocument();
    expect(screen.getByLabelText("Carregando ações do dia")).toBeInTheDocument();
    expect(screen.getByLabelText("Carregando produtos parados")).toBeInTheDocument();
    expect(container.querySelector(".recharts-wrapper")).toBeNull();
  });

  it("mostra erro em pt-BR e recupera com 'Tentar novamente'", async () => {
    const user = userEvent.setup();
    callAction
      .mockResolvedValueOnce({ ok: false, error: { code: "INTERNAL", message: "Falha ao consultar o painel." } })
      .mockResolvedValueOnce({ ok: true, data: SUMMARY });
    renderDashboard();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Não foi possível carregar a visão geral.");
    expect(alert).toHaveTextContent("Falha ao consultar o painel.");

    await user.click(within(alert).getByRole("button", { name: "Tentar novamente" }));
    await screen.findByRole("table", { name: /Vencimentos por semana/ });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(callAction).toHaveBeenCalledTimes(2);
  });

  it("Tab pula o gráfico (aria-hidden sem tab stop) e vai para Ação hoje", async () => {
    const user = userEvent.setup();
    callAction.mockResolvedValue({ ok: true, data: SUMMARY });
    const { container } = renderDashboard();
    await screen.findByRole("table", { name: /Vencimentos por semana/ });
    await waitFor(() => expect(container.querySelectorAll(".recharts-bar-rectangle")).toHaveLength(12));

    const chart = container.querySelector("[data-slot=expiry-timeline] [aria-hidden=true]")!;
    const focusables = Array.from(chart.querySelectorAll<HTMLElement | SVGElement>("[tabindex]")).filter(
      (el) => Number(el.getAttribute("tabindex")) >= 0,
    );
    expect(focusables).toHaveLength(0);

    await user.tab();
    expect(chart.contains(document.activeElement)).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("link", { name: /Lotes vencidos para retirar/ }));
  });

  it("refetch que falha mantém os dados com aviso e recupera no retry", async () => {
    const user = userEvent.setup();
    callAction
      .mockResolvedValueOnce({ ok: true, data: SUMMARY })
      .mockResolvedValueOnce({ ok: false, error: { code: "INTERNAL", message: "Falha ao consultar o painel." } })
      .mockResolvedValueOnce({ ok: true, data: { ...SUMMARY, stockouts: 9 } });
    const { client } = renderDashboard();
    await screen.findByRole("table", { name: /Vencimentos por semana/ });

    await client.refetchQueries({ queryKey: ["dashboard", "summary"] });
    const warning = await screen.findByRole("status");
    expect(warning).toHaveTextContent("Não foi possível atualizar agora; exibindo os últimos dados carregados.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("table", { name: /Vencimentos por semana/ })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Losartana 50mg" })).toBeInTheDocument();

    await user.click(within(warning).getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() => expect(screen.queryByText(/Não foi possível atualizar agora/)).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByText("9")).toBeInTheDocument());
    expect(callAction).toHaveBeenCalledTimes(3);
  });

  it("vazio: 12 semanas zeradas e nenhum produto parado mostram mensagens úteis", async () => {
    callAction.mockResolvedValue({
      ok: true,
      data: {
        ...SUMMARY,
        expiry_timeline: WEEK_STARTS.map((week_start) => ({ week_start, lots: 0, units: 0, value: 0 })),
        top_idle: [],
      },
    });
    renderDashboard();

    expect(await screen.findByText("Nenhum lote vence nas próximas 12 semanas.")).toBeInTheDocument();
    const timeline = screen.getByRole("table", { name: /Vencimentos por semana/ });
    expect(within(timeline).getAllByRole("row")).toHaveLength(13);
    expect(screen.getByText("Nenhum produto parado: todos os itens com saldo tiveram venda recente.")).toBeInTheDocument();
  });

  it("atualiza a cada 5 minutos", () => {
    expect(DASHBOARD_REFETCH_MS).toBe(300_000);
  });
});
