import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, LotRow, StockMovement } from "@/lib/contracts";

const callAction = vi.fn<(name: string, input?: unknown) => Promise<ActionResult<unknown>>>();
vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => callAction(name, input),
  isMocked: () => false,
}));

const { WriteOffExpiredDialog } = await import("@/components/stock/write-off-expired-dialog");

const DIPIRONA: LotRow = {
  lot_id: "20000000-0000-4000-8000-000000000001",
  product_id: "10000000-0000-4000-8000-000000000001",
  lot_number: "LOT-2401A",
  expires_on: "2026-11-27",
  balance: 12,
  expiry_status: "expired",
  product_name: "Dipirona Monoidratada 500mg",
  product_ean: "7891058000110",
  classification: "free",
  days_to_expiry: -4,
  location: "G01 · P2",
};
const RIVOTRIL: LotRow = {
  ...DIPIRONA,
  lot_id: "20000000-0000-4000-8000-000000000013",
  product_id: "10000000-0000-4000-8000-000000000003",
  lot_number: "RIV-8801",
  expires_on: "2026-11-29",
  balance: 4,
  product_name: "Rivotril 2mg",
  classification: "controlled",
  days_to_expiry: -2,
};

const MOVEMENT: StockMovement = {
  id: 99,
  lot_id: DIPIRONA.lot_id,
  product_id: DIPIRONA.product_id,
  type: "expiry",
  quantity: -12,
  reason: "Baixa por vencimento",
  user_id: "00000000-0000-4000-8000-000000000004",
  occurred_at: "2026-12-01T10:00:00-03:00",
  sale_id: null,
  dispensation_id: null,
  nfe_import_id: null,
  inventory_count_id: null,
  transfer_group: null,
  reverses_movement_id: null,
};

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Baixar vencidos
      </button>
      <WriteOffExpiredDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

function renderHarness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  callAction.mockReset();
  callAction.mockImplementation(async (name) => {
    if (name === "stock.listLots") return { ok: true, data: { rows: [DIPIRONA, RIVOTRIL], total: 2, page: 1, pageSize: 200 } };
    if (name === "stock.writeOffExpired") return { ok: true, data: { movements: [MOVEMENT], skipped_rt_required: [RIVOTRIL.lot_id] } };
    return { ok: false, error: { code: "INTERNAL", message: "inesperado" } };
  });
});
afterEach(cleanup);

describe("Baixar vencidos — confirmação e resultado", () => {
  it("confirma, chama stock.writeOffExpired com o motivo e mostra baixados + controlados pulados", async () => {
    const user = userEvent.setup();
    renderHarness();
    await user.click(screen.getByRole("button", { name: "Baixar vencidos" }));

    const dialog = await screen.findByRole("alertdialog", { name: "Baixar lotes vencidos?" });
    await waitFor(() => expect(dialog).toHaveTextContent("2 lotes vencidos"));
    expect(dialog).toHaveTextContent("2 lotes vencidos · 16 un.");
    expect(dialog).toHaveTextContent("1 de controlado/antimicrobiano");
    expect(callAction).toHaveBeenCalledWith("stock.listLots", expect.objectContaining({ expiry_status: ["expired"], only_with_balance: true }));
    // Foco inicial no Cancelar (ação destrutiva não fica pré-selecionada).
    expect(within(dialog).getByRole("button", { name: "Cancelar" })).toHaveFocus();

    await user.click(within(dialog).getByRole("button", { name: "Baixar vencidos" }));

    const result = await screen.findByRole("alertdialog", { name: "Baixa de vencidos concluída" });
    expect(callAction).toHaveBeenCalledWith("stock.writeOffExpired", { reason: "Baixa por vencimento" });
    expect(result).toHaveTextContent("1 lote baixado · 12 un. retiradas do estoque.");
    const skipped = within(result).getByRole("status");
    expect(skipped).toHaveTextContent("1 lote de controlado/antimicrobiano não foi baixado: exige o farmacêutico RT.");
    expect(skipped).toHaveTextContent("Rivotril 2mg · lote RIV-8801 · venceu em 29/11/2026");

    await user.click(within(result).getByRole("button", { name: "Fechar" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("Cancelar e Esc não baixam nada", async () => {
    const user = userEvent.setup();
    renderHarness();
    await user.click(screen.getByRole("button", { name: "Baixar vencidos" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Baixar vencidos" }));
    await screen.findByRole("alertdialog");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(callAction).not.toHaveBeenCalledWith("stock.writeOffExpired", expect.anything());
  });

  it("motivo curto bloqueia a confirmação; erro do servidor aparece em pt-BR", async () => {
    const user = userEvent.setup();
    callAction.mockImplementation(async (name) => {
      if (name === "stock.listLots") return { ok: true, data: { rows: [DIPIRONA], total: 1, page: 1, pageSize: 200 } };
      return { ok: false, error: { code: "FORBIDDEN", message: "Seu perfil não pode dar baixa de estoque." } };
    });
    renderHarness();
    await user.click(screen.getByRole("button", { name: "Baixar vencidos" }));
    const dialog = await screen.findByRole("alertdialog");
    await waitFor(() => expect(dialog).toHaveTextContent("1 lote vencido"));

    const reason = within(dialog).getByLabelText("Motivo");
    await user.clear(reason);
    await user.type(reason, "ok");
    expect(within(dialog).getByText("Informe o motivo (mínimo 3 caracteres)")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Baixar vencidos" })).toBeDisabled();

    await user.type(reason, " vencido");
    await user.click(within(dialog).getByRole("button", { name: "Baixar vencidos" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Seu perfil não pode dar baixa de estoque.");
    expect(callAction).toHaveBeenCalledWith("stock.writeOffExpired", { reason: "ok vencido" });
  });

  it("sem vencidos: avisa e não deixa confirmar", async () => {
    const user = userEvent.setup();
    callAction.mockImplementation(async () => ({ ok: true, data: { rows: [], total: 0, page: 1, pageSize: 200 } }));
    renderHarness();
    await user.click(screen.getByRole("button", { name: "Baixar vencidos" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(await within(dialog).findByText("Nenhum lote vencido com saldo. Nada a baixar.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Baixar vencidos" })).toBeDisabled();
  });
});
