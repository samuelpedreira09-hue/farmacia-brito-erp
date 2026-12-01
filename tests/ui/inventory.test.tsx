import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, domAnimation } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, InventoryDetail, InventoryLine, LotRow } from "@/lib/contracts";

const callAction = vi.fn<(name: string, input?: unknown) => Promise<ActionResult<unknown>>>();
vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => callAction(name, input),
  isMocked: () => false,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
let searchParams = new URLSearchParams();
const router = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/estoque/inventario", useSearchParams: () => searchParams }));

const { InventoryView, summarize } = await import("@/components/inventory/inventory-view");

const COUNT_ID = "70000000-0000-4000-8000-000000000001";
const RIV = { id: "10000000-0000-4000-8000-000000000003", ean: "7896226500126", name: "Rivotril 2mg", classification: "controlled" };
const LOT_A: LotRow = {
  lot_id: "20000000-0000-4000-8000-000000000003",
  product_id: RIV.id,
  lot_number: "RIV-9910",
  expires_on: "2026-12-15",
  balance: 19,
  expiry_status: "critical",
  product_name: RIV.name,
  product_ean: RIV.ean,
  classification: "controlled",
  days_to_expiry: 14,
  location: "CF / B1",
};

function detail(counted: number | null): InventoryDetail {
  const line: InventoryLine = {
    lot_id: LOT_A.lot_id,
    product_id: RIV.id,
    product_name: RIV.name,
    lot_number: LOT_A.lot_number,
    expires_on: LOT_A.expires_on,
    system_balance: 19,
    counted,
    difference: counted === null ? null : counted - 19,
  };
  return { id: COUNT_ID, description: "Armário de controlados", status: "open", started_at: "2026-12-01T08:00:00-03:00", started_by_name: "Joana Estoquista", lines: counted === null ? [] : [line] };
}

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LazyMotion features={domAnimation}>
        <InventoryView />
      </LazyMotion>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  callAction.mockReset();
  router.replace.mockReset();
  searchParams = new URLSearchParams();
});
afterEach(cleanup);

describe("Inventário", () => {
  it("iniciar valida a descrição e abre o inventário criado", async () => {
    const user = userEvent.setup();
    callAction.mockResolvedValue({ ok: true, data: { id: COUNT_ID } });
    renderView();
    const form = screen.getByRole("form", { name: "Iniciar inventário" });
    await user.type(within(form).getByLabelText("Descrição"), "G1");
    await user.click(within(form).getByRole("button", { name: "Iniciar contagem" }));
    expect(within(form).getByText("Descreva o inventário (ex.: Gôndola G01)")).toBeInTheDocument();
    await user.type(within(form).getByLabelText("Descrição"), "0 inteira");
    await user.click(within(form).getByRole("button", { name: "Iniciar contagem" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/estoque/inventario?inv=${COUNT_ID}`, { scroll: false }));
    expect(callAction).toHaveBeenCalledWith("inventory.start", { description: "G10 inteira" });
  });

  it("bipar → escolher lote (FEFO) → contar mostra sistema × contado × diferença colorida", async () => {
    const user = userEvent.setup();
    searchParams = new URLSearchParams({ inv: COUNT_ID });
    let counted: number | null = null;
    callAction.mockImplementation(async (name, input) => {
      if (name === "inventory.get") return { ok: true, data: detail(counted) };
      if (name === "products.getByEan") return { ok: true, data: { ...RIV, stock: {} } };
      if (name === "stock.listLots") {
        expect(input).toMatchObject({ product_id: RIV.id, sort: [{ id: "expires_on", desc: false }] });
        return { ok: true, data: { rows: [LOT_A], total: 1, page: 1, pageSize: 50 } };
      }
      if (name === "inventory.recordCount") {
        counted = (input as { counted: number }).counted;
        return { ok: true, data: {} };
      }
      return { ok: false, error: { code: "INTERNAL", message: "inesperado" } };
    });
    renderView();
    expect(await screen.findByText("Nenhum lote contado ainda. Bipe um produto para começar.")).toBeInTheDocument();

    await user.click(screen.getByRole("textbox", { name: /Leitor de código de barras/ }));
    await user.keyboard(`${RIV.ean}{Enter}`);
    await user.click(await screen.findByRole("button", { name: /RIV-9910/ }));

    const form = screen.getByRole("form", { name: /Contagem de Rivotril 2mg · lote RIV-9910/ });
    expect(form).toHaveTextContent("Saldo no sistema: 19 un.");
    const qty = within(form).getByLabelText("Quantidade contada");
    expect(qty).toHaveFocus();
    await user.type(qty, "1.5");
    await user.click(within(form).getByRole("button", { name: "Registrar" }));
    expect(within(form).getByText("Informe um número inteiro (ex.: 10 ou 1.500)")).toBeInTheDocument();
    await user.clear(qty);
    await user.type(qty, "17{Enter}");

    const table = await screen.findByRole("table", { name: /Lotes do inventário/ });
    const diff = within(table).getByText("-2");
    expect(diff).toHaveAttribute("data-slot", "inventory-diff");
    expect(diff.className).toContain("text-expiry-expired");
    expect(callAction).toHaveBeenCalledWith("inventory.recordCount", { count_id: COUNT_ID, lot_id: LOT_A.lot_id, counted: 17 });
  });

  it("fechar mostra resumo e avisa que diferença em controlado exige RT", async () => {
    const user = userEvent.setup();
    searchParams = new URLSearchParams({ inv: COUNT_ID });
    callAction.mockImplementation(async (name) => {
      if (name === "inventory.get") return { ok: true, data: detail(17) };
      if (name === "auth.getSession") return { ok: true, data: { profile: { role: "stock_keeper" } } };
      if (name === "products.get") return { ok: true, data: { product: { id: RIV.id, name: RIV.name, classification: "controlled" } } };
      if (name === "inventory.close") return { ok: false, error: { code: "RT_REQUIRED", message: "Ajuste de controlado exige o farmacêutico RT." } };
      return { ok: false, error: { code: "INTERNAL", message: "inesperado" } };
    });
    renderView();
    await user.click(await screen.findByRole("button", { name: "Fechar inventário" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Fechar o inventário?" });
    expect(dialog).toHaveTextContent("1 lote contado · 0 sem contagem");
    expect(dialog).toHaveTextContent("1 com diferença: +0 / -2 un.");
    expect(await within(dialog).findByText(/Diferença em controlado\/antimicrobiano \(Rivotril 2mg\) exige o farmacêutico RT\./)).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Com o seu perfil o fechamento será recusado");

    await user.click(within(dialog).getByRole("button", { name: "Fechar inventário" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Ajuste de controlado exige o farmacêutico RT.");
  });

  it("duplo clique em Fechar inventário → um único inventory.close", async () => {
    const user = userEvent.setup();
    searchParams = new URLSearchParams({ inv: COUNT_ID });
    let resolveClose: (v: ActionResult<unknown>) => void = () => {};
    callAction.mockImplementation(async (name) => {
      if (name === "inventory.get") return { ok: true, data: detail(19) };
      if (name === "auth.getSession") return { ok: true, data: { profile: { role: "pharmacist" } } };
      if (name === "inventory.close") return new Promise<ActionResult<unknown>>((r) => (resolveClose = r));
      return { ok: true, data: { product: { id: RIV.id, name: RIV.name, classification: "controlled" } } };
    });
    renderView();
    await user.click(await screen.findByRole("button", { name: "Fechar inventário" }));
    const dialog = await screen.findByRole("alertdialog");
    const closeButton = within(dialog).getByRole("button", { name: "Fechar inventário" });
    act(() => {
      fireEvent.click(closeButton);
      fireEvent.click(closeButton);
    });
    await waitFor(() => expect(callAction.mock.calls.filter(([n]) => n === "inventory.close")).toHaveLength(1));
    resolveClose({ ok: true, data: { movements: [] } });
    await screen.findByText(/Inventário fechado: 0 ajustes registrados./);
    expect(callAction.mock.calls.filter(([n]) => n === "inventory.close")).toHaveLength(1);
  });

  it("summarize conta contados, pendentes e soma diferenças", () => {
    const base = { product_id: "p", product_name: "X", lot_number: "L", expires_on: "2027-01-01", system_balance: 10 };
    expect(
      summarize([
        { ...base, lot_id: "1", counted: 12, difference: 2 },
        { ...base, lot_id: "2", counted: 7, difference: -3 },
        { ...base, lot_id: "3", counted: 10, difference: 0 },
        { ...base, lot_id: "4", counted: null, difference: null },
      ]),
    ).toEqual({ counted: 3, pending: 1, withDiff: 2, plus: 2, minus: -3 });
  });
});
