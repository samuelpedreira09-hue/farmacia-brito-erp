import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, LotRow, MovementRow } from "@/lib/contracts";

const callAction = vi.fn<(name: string, input?: unknown) => Promise<ActionResult<unknown>>>();
vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => callAction(name, input),
  isMocked: () => false,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let searchParams = new URLSearchParams();
const router = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/estoque/lotes",
  useSearchParams: () => searchParams,
}));

const { LotDrawer } = await import("@/components/stock/lot-drawer");
const { LotsView } = await import("@/components/stock/lots-view");

const LOT: LotRow = {
  lot_id: "20000000-0000-4000-8000-000000000002",
  product_id: "10000000-0000-4000-8000-000000000002",
  lot_number: "AMX-2508",
  expires_on: "2026-12-01",
  balance: 1,
  expiry_status: "critical",
  product_name: "Amoxicilina 500mg",
  product_ean: "7896004712345",
  classification: "antimicrobial",
  days_to_expiry: 0,
  location: "G03 / P1",
};
const REF = { lot_id: LOT.lot_id, product_id: LOT.product_id, lot_number: LOT.lot_number };

const ENTRY: MovementRow = {
  id: 7,
  lot_id: LOT.lot_id,
  product_id: LOT.product_id,
  type: "entry",
  quantity: 1,
  reason: "Entrada de mercadoria",
  user_id: "00000000-0000-4000-8000-000000000004",
  occurred_at: "2026-11-20T09:00:00-03:00",
  sale_id: null,
  dispensation_id: null,
  nfe_import_id: null,
  inventory_count_id: null,
  transfer_group: null,
  reverses_movement_id: null,
  lot_number: LOT.lot_number,
  product_name: LOT.product_name,
  user_name: "Joana Estoquista",
};

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  callAction.mockReset();
  searchParams = new URLSearchParams();
});
afterEach(cleanup);

describe("Drawer do lote — detalhe atual", () => {
  it("busca o lote pelo lot_id; após estornar, saldo vai a 0 e o Drawer continua aberto", async () => {
    const user = userEvent.setup();
    let reversed = false;
    callAction.mockImplementation(async (name, input) => {
      if (name === "stock.listLots") {
        expect(input).toMatchObject({ product_id: LOT.product_id, q: LOT.lot_number, only_with_balance: false });
        // Outro lote com o mesmo prefixo vem junto: o Drawer escolhe pelo lot_id.
        const other = { ...LOT, lot_id: "20000000-0000-4000-8000-000000000099", lot_number: "AMX-2508B", balance: 50 };
        return { ok: true, data: { rows: [other, { ...LOT, balance: reversed ? 0 : 1 }], total: 2, page: 1, pageSize: 20 } };
      }
      if (name === "stock.listMovements") {
        const rows = reversed
          ? [{ ...ENTRY, id: 8, type: "adjustment", quantity: -1, reason: "Lançamento duplicado", reverses_movement_id: 7 }, ENTRY]
          : [ENTRY];
        return { ok: true, data: { rows, total: rows.length, page: 1, pageSize: 100 } };
      }
      if (name === "stock.reverseMovement") {
        reversed = true;
        return { ok: true, data: { ...ENTRY, id: 8 } };
      }
      return { ok: false, error: { code: "INTERNAL", message: "inesperado" } };
    });
    wrap(<LotDrawer lot={REF} onOpenChange={vi.fn()} />);

    const balance = await screen.findByText((_, el) => el?.getAttribute("data-slot") === "lot-balance");
    expect(balance).toHaveTextContent("1 un.");

    await user.click(await screen.findByRole("button", { name: /^Estornar entrada/ }));
    const dialog = await screen.findByRole("alertdialog", { name: "Estornar movimentação?" });
    await user.type(within(dialog).getByLabelText("Motivo do estorno"), "Lançamento duplicado");
    await user.click(within(dialog).getByRole("button", { name: "Estornar" }));

    await waitFor(() => expect(screen.getByText((_, el) => el?.getAttribute("data-slot") === "lot-balance")).toHaveTextContent(/^0 un\./));
    expect(screen.getByRole("status")).toHaveTextContent("Lote sem saldo");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("(estorno do #7)")).toBeInTheDocument();
    expect(callAction).toHaveBeenCalledWith("stock.reverseMovement", { movement_id: 7, reason: "Lançamento duplicado" });
  });

  it("lote fora da 1ª página da busca por trecho: pagina até achar pelo lot_id", async () => {
    // 250 lotes do mesmo produto casam com "AMX-2508" (AMX-2508-001…); o alvo é o 231º.
    const all = Array.from({ length: 250 }, (_, i) => ({
      ...LOT,
      lot_id: `20000000-0000-4000-8000-${String(1000 + i).padStart(12, "0")}`,
      lot_number: `AMX-2508-${String(i).padStart(3, "0")}`,
      balance: 9,
    }));
    all[230] = { ...LOT, balance: 3 };
    callAction.mockImplementation(async (name, input) => {
      if (name === "stock.listLots") {
        const { page, pageSize } = input as { page: number; pageSize: number };
        return { ok: true, data: { rows: all.slice((page - 1) * pageSize, page * pageSize), total: all.length, page, pageSize } };
      }
      return { ok: true, data: { rows: [ENTRY], total: 1, page: 1, pageSize: 100 } };
    });
    wrap(<LotDrawer lot={REF} onOpenChange={vi.fn()} />);
    await waitFor(() => expect(screen.getByText((_, el) => el?.getAttribute("data-slot") === "lot-balance")).toHaveTextContent(/^3 un./));
    const pages = callAction.mock.calls.filter(([n]) => n === "stock.listLots").map(([, i]) => (i as { page: number }).page);
    expect(pages).toEqual([1, 2]);
  });

  it("lote inexistente: lê até o fim e mostra erro com Tentar novamente", async () => {
    callAction.mockImplementation(async (name, input) => {
      if (name === "stock.listLots") {
        const { page } = input as { page: number };
        return { ok: true, data: { rows: page === 1 ? [{ ...LOT, lot_id: "20000000-0000-4000-8000-000000000777" }] : [], total: 1, page, pageSize: 200 } };
      }
      return { ok: true, data: { rows: [], total: 0, page: 1, pageSize: 100 } };
    });
    wrap(<LotDrawer lot={REF} onOpenChange={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Lote não encontrado.");
  });

  it("Estornar: dois cliques no mesmo tick → um único stock.reverseMovement", async () => {
    const user = userEvent.setup();
    let resolveReverse: (v: ActionResult<unknown>) => void = () => {};
    callAction.mockImplementation(async (name) => {
      if (name === "stock.listLots") return { ok: true, data: { rows: [LOT], total: 1, page: 1, pageSize: 200 } };
      if (name === "stock.listMovements") return { ok: true, data: { rows: [ENTRY], total: 1, page: 1, pageSize: 100 } };
      if (name === "stock.reverseMovement") return new Promise<ActionResult<unknown>>((r) => (resolveReverse = r));
      return { ok: false, error: { code: "INTERNAL", message: "inesperado" } };
    });
    wrap(<LotDrawer lot={REF} onOpenChange={vi.fn()} />);
    await user.click(await screen.findByRole("button", { name: /^Estornar entrada/ }));
    const dialog = await screen.findByRole("alertdialog");
    await user.type(within(dialog).getByLabelText("Motivo do estorno"), "Lançamento duplicado");
    const confirm = within(dialog).getByRole("button", { name: "Estornar" });
    act(() => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    const calls = () => callAction.mock.calls.filter(([n]) => n === "stock.reverseMovement").length;
    await waitFor(() => expect(calls()).toBe(1));
    resolveReverse({ ok: true, data: { ...ENTRY, id: 8 } });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(calls()).toBe(1);
  });

  it("avisa quando o extrato mostra só os 100 movimentos mais recentes", async () => {
    callAction.mockImplementation(async (name) => {
      if (name === "stock.listLots") return { ok: true, data: { rows: [LOT], total: 1, page: 1, pageSize: 20 } };
      return { ok: true, data: { rows: [ENTRY], total: 140, page: 1, pageSize: 100 } };
    });
    wrap(<LotDrawer lot={REF} onOpenChange={vi.fn()} />);
    expect(await screen.findByText(/Mostrando os 100 movimentos mais recentes de 140\./)).toBeInTheDocument();
  });
});

describe("Lotes — ?q= da URL", () => {
  it("mudança de q com a tela montada refaz a busca na página 1", async () => {
    callAction.mockResolvedValue({ ok: true, data: { rows: [], total: 0, page: 1, pageSize: 25 } });
    searchParams = new URLSearchParams({ status: "expired", q: "LOT-1" });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { rerender } = render(<LotsView />, { wrapper });
    await waitFor(() => expect(callAction).toHaveBeenCalledWith("stock.listLots", expect.objectContaining({ q: "LOT-1", page: 1, expiry_status: ["expired"] })));
    expect(screen.getByRole("searchbox")).toHaveValue("LOT-1");

    // Mesmo componente montado e mesmo QueryClient: só a URL muda.
    searchParams = new URLSearchParams({ status: "critical", q: "AMX-2508" });
    rerender(<LotsView />);
    await waitFor(() => expect(screen.getByRole("searchbox")).toHaveValue("AMX-2508"));
    await waitFor(() =>
      expect(callAction).toHaveBeenCalledWith("stock.listLots", expect.objectContaining({ q: "AMX-2508", page: 1, expiry_status: ["critical"] })),
    );
  });
});
