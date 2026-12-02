import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, LotRow } from "@/lib/contracts";

const callAction = vi.fn<(name: string, input?: unknown) => Promise<ActionResult<unknown>>>();
vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => callAction(name, input),
  isMocked: () => false,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { LossDialog } = await import("@/components/stock/loss-dialog");

const LOT = (classification: LotRow["classification"]): LotRow => ({
  lot_id: "20000000-0000-4000-8000-000000000003",
  product_id: "10000000-0000-4000-8000-000000000003",
  lot_number: "RIV-9910",
  expires_on: "2027-01-15",
  balance: 19,
  expiry_status: "ok",
  product_name: "Rivotril 2mg",
  product_ean: "7896226500126",
  classification,
  days_to_expiry: 45,
  location: null,
});

function renderDialog(lot: LotRow, onOpenChange = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <LossDialog lot={lot} open onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  );
  return { onOpenChange, dialog: screen.getByRole("alertdialog") };
}

beforeEach(() => {
  callAction.mockReset();
  callAction.mockResolvedValue({ ok: true, data: { id: 1 } });
});
afterEach(cleanup);

describe("Registrar perda (SNGPC)", () => {
  it("controlado exige o motivo oficial; envia loss_reason_code e quantidade negativa", async () => {
    const user = userEvent.setup();
    const { dialog, onOpenChange } = renderDialog(LOT("controlled"));
    await user.type(within(dialog).getByLabelText("Quantidade perdida"), "2");
    await user.type(within(dialog).getByLabelText("Descrição"), "Frasco quebrado");
    await user.click(within(dialog).getByRole("button", { name: "Registrar perda" }));
    expect(within(dialog).getByText("Controlado/antimicrobiano exige o motivo oficial (SNGPC)")).toBeInTheDocument();
    expect(callAction).not.toHaveBeenCalled();

    const select = within(dialog).getByLabelText(/^Motivo oficial \(SNGPC\)/);
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toContain("Avaria");
    await user.selectOptions(select, "2");
    await user.click(within(dialog).getByRole("button", { name: "Registrar perda" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(callAction).toHaveBeenCalledWith("stock.registerLotMovement", {
      lot_id: LOT("controlled").lot_id,
      type: "loss",
      quantity: -2,
      reason: "Frasco quebrado",
      loss_reason_code: 2,
    });
  });

  it("produto livre: motivo oficial é opcional; quantidade acima do saldo é recusada", async () => {
    const user = userEvent.setup();
    const { dialog } = renderDialog(LOT("free"));
    await user.type(within(dialog).getByLabelText("Quantidade perdida"), "20");
    await user.type(within(dialog).getByLabelText("Descrição"), "Avaria no transporte");
    await user.click(within(dialog).getByRole("button", { name: "Registrar perda" }));
    expect(within(dialog).getByText("Máximo: saldo do lote (19 un.)")).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText("Quantidade perdida"));
    await user.type(within(dialog).getByLabelText("Quantidade perdida"), "1");
    await user.click(within(dialog).getByRole("button", { name: "Registrar perda" }));
    await waitFor(() => expect(callAction).toHaveBeenCalledWith("stock.registerLotMovement", expect.objectContaining({ quantity: -1, loss_reason_code: undefined })));
  });

  it("erro do banco (RT) aparece em pt-BR; clique duplo → uma chamada", async () => {
    let resolve: (v: ActionResult<unknown>) => void = () => {};
    callAction.mockImplementation(() => new Promise((r) => (resolve = r)));
    const user = userEvent.setup();
    const { dialog } = renderDialog(LOT("antimicrobial"));
    await user.type(within(dialog).getByLabelText("Quantidade perdida"), "1");
    await user.selectOptions(within(dialog).getByLabelText(/^Motivo oficial/), "1");
    await user.type(within(dialog).getByLabelText("Descrição"), "Furto na loja");
    const confirm = within(dialog).getByRole("button", { name: "Registrar perda" });
    act(() => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    await waitFor(() => expect(callAction).toHaveBeenCalledTimes(1));
    resolve({ ok: false, error: { code: "RT_REQUIRED", message: "Movimentação de controlado/antimicrobiano exige o farmacêutico RT." } });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("exige o farmacêutico RT");
    expect(callAction).toHaveBeenCalledTimes(1);
  });
});
