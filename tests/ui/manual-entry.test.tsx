import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, domAnimation } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/lib/contracts";

const callAction = vi.fn<(name: string, input?: unknown) => Promise<ActionResult<unknown>>>();
vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => callAction(name, input),
  isMocked: () => false,
}));
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({ toast: { success: (m: string) => toastSuccess(m), error: vi.fn() } }));

const { ManualEntry } = await import("@/components/entries/manual-entry");

const PRODUCT = {
  id: "10000000-0000-4000-8000-000000000001",
  ean: "7891058000110",
  name: "Dipirona Monoidratada 500mg",
  active_ingredient: "Dipirona",
  manufacturer_id: null,
  presentation: "10 comprimidos",
  anvisa_registry: null,
  ncm: null,
  classification: "free",
  controlled_list: null,
  cost_price: 3.1,
  sale_price: 6.9,
  pmc: 9.9,
  min_stock: 20,
  location_aisle: "G01",
  location_shelf: "P2",
  active: true,
  created_at: "2026-10-01T12:00:00-03:00",
  updated_at: "2026-10-01T12:00:00-03:00",
  stock: { product_id: "10000000-0000-4000-8000-000000000001", total_balance: 12, sellable_balance: 12, next_expiry: "2027-01-01", min_stock: 20, below_min: true },
};

const CONTROLLED = {
  ...PRODUCT,
  id: "10000000-0000-4000-8000-000000000002",
  ean: "7891058000226",
  name: "Clonazepam 2mg",
  classification: "controlled",
  controlled_list: "C1",
};

function renderEntry() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LazyMotion features={domAnimation}>
        <ManualEntry />
      </LazyMotion>
    </QueryClientProvider>,
  );
}

async function scan(user: ReturnType<typeof userEvent.setup>, ean: string) {
  const scanner = screen.getByRole("textbox", { name: /Leitor de código de barras/ });
  await user.click(scanner);
  await user.keyboard(`${ean}{Enter}`);
}

beforeEach(() => {
  callAction.mockReset();
  toastSuccess.mockReset();
});
afterEach(cleanup);

describe("Entrada manual", () => {
  it("lote existente com outra validade: erro do banco aparece no campo Validade", async () => {
    const user = userEvent.setup();
    callAction.mockImplementation(async (name) => {
      if (name === "products.getByEan") return { ok: true, data: PRODUCT };
      if (name === "catalog.listSuppliers") return { ok: true, data: [] };
      if (name === "stock.registerEntry") {
        return { ok: false, error: { code: "BUSINESS_RULE", message: "O lote LOT-1 já existe com validade 2027-01-01; a validade informada (2027-02-01) é diferente." } };
      }
      return { ok: false, error: { code: "INTERNAL", message: "inesperado" } };
    });
    renderEntry();
    expect(screen.getByRole("textbox", { name: /Leitor de código de barras/ })).toHaveFocus();
    await scan(user, PRODUCT.ean);

    const form = await screen.findByRole("form", { name: `Entrada de ${PRODUCT.name}` });
    expect(callAction).toHaveBeenCalledWith("products.getByEan", { ean: PRODUCT.ean });
    expect(within(form).getByLabelText(/^Lote/)).toHaveFocus();

    await user.type(within(form).getByLabelText(/^Lote/), "LOT-1");
    await user.type(within(form).getByLabelText(/^Validade/), "01022027");
    await user.type(within(form).getByLabelText(/^Quantidade/), "24");
    await user.type(within(form).getByLabelText(/^Custo unitário/), "3,05");
    await user.click(within(form).getByRole("button", { name: "Registrar entrada" }));

    const validade = within(form).getByLabelText(/^Validade/);
    await waitFor(() => expect(validade).toHaveAttribute("aria-invalid", "true"));
    expect(within(form).getByText(/já existe com validade 2027-01-01/)).toBeInTheDocument();
    expect(validade).toHaveFocus();
    expect(callAction).toHaveBeenCalledWith("stock.registerEntry", {
      product_id: PRODUCT.id,
      lot_number: "LOT-1",
      expires_on: "2027-02-01",
      quantity: 24,
      unit_cost: 3.05,
      reason: "Entrada de mercadoria",
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("data da NF é obrigatória para controlado/antimicrobiano e vai como invoice_date", async () => {
    const user = userEvent.setup();
    callAction.mockImplementation(async (name) => {
      if (name === "products.getByEan") return { ok: true, data: CONTROLLED };
      if (name === "catalog.listSuppliers") return { ok: true, data: [] };
      if (name === "stock.registerEntry") return { ok: true, data: { lot: { lot_number: "LOT-C" }, movement: {}, lot_created: true } };
      return { ok: false, error: { code: "INTERNAL", message: "inesperado" } };
    });
    renderEntry();
    await scan(user, CONTROLLED.ean);

    const form = await screen.findByRole("form", { name: `Entrada de ${CONTROLLED.name}` });
    await user.type(within(form).getByLabelText(/^Lote/), "LOT-C");
    await user.type(within(form).getByLabelText(/^Validade/), "30/06/2027");
    await user.type(within(form).getByLabelText(/^Quantidade/), "10");
    await user.click(within(form).getByRole("button", { name: "Registrar entrada" }));

    expect(await within(form).findByText("Informe a data da NF")).toBeInTheDocument();
    expect(callAction).not.toHaveBeenCalledWith("stock.registerEntry", expect.anything());

    await user.type(within(form).getByLabelText(/^Data da NF/), "15012027");
    await user.click(within(form).getByRole("button", { name: "Registrar entrada" }));

    await waitFor(() =>
      expect(callAction).toHaveBeenCalledWith(
        "stock.registerEntry",
        expect.objectContaining({ invoice_date: "2027-01-15", lot_number: "LOT-C" }),
      ),
    );
  });

  it("valida no cliente: validade obrigatória, data inválida e quantidade inteira", async () => {
    const user = userEvent.setup();
    callAction.mockImplementation(async (name) => (name === "products.getByEan" ? { ok: true, data: PRODUCT } : { ok: true, data: [] }));
    renderEntry();
    await scan(user, PRODUCT.ean);
    const form = await screen.findByRole("form");
    await user.click(within(form).getByRole("button", { name: "Registrar entrada" }));
    expect(await within(form).findByText("Informe a validade")).toBeInTheDocument();
    expect(within(form).getByText("Informe o lote")).toBeInTheDocument();
    expect(within(form).getByText("Informe a quantidade")).toBeInTheDocument();

    await user.type(within(form).getByLabelText(/^Validade/), "31/02/2027");
    await user.type(within(form).getByLabelText(/^Quantidade/), "1.5");
    await user.click(within(form).getByRole("button", { name: "Registrar entrada" }));
    expect(await within(form).findByText("Data inválida. Use dd/mm/aaaa")).toBeInTheDocument();
    expect(within(form).getByText("Informe um número inteiro (ex.: 10 ou 1.500)")).toBeInTheDocument();
    expect(callAction).not.toHaveBeenCalledWith("stock.registerEntry", expect.anything());
  });

  it("sucesso: toast pt-BR, formulário some e o scanner volta a ter foco", async () => {
    const user = userEvent.setup();
    callAction.mockImplementation(async (name) => {
      if (name === "products.getByEan") return { ok: true, data: PRODUCT };
      if (name === "stock.registerEntry") return { ok: true, data: { lot: { lot_number: "LOT-9" }, movement: {}, lot_created: true } };
      return { ok: true, data: [] };
    });
    renderEntry();
    await scan(user, PRODUCT.ean);
    const form = await screen.findByRole("form");
    await user.type(within(form).getByLabelText(/^Lote/), "LOT-9");
    await user.type(within(form).getByLabelText(/^Validade/), "30/06/2027");
    await user.type(within(form).getByLabelText(/^Quantidade/), "1.200");
    await user.click(within(form).getByRole("button", { name: "Registrar entrada" }));

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Entrada registrada: +1.200 un. no lote LOT-9 (lote novo)."));
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("textbox", { name: /Leitor de código de barras/ })).toHaveFocus());
  });

  it("EAN sem produto ativo: oferece cadastrar", async () => {
    const user = userEvent.setup();
    callAction.mockResolvedValue({ ok: true, data: null });
    renderEntry();
    await scan(user, "7891234567895");
    expect(await screen.findByText("Nenhum produto ativo com o EAN 7891234567895.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Cadastrar produto" })).toHaveAttribute("href", "/estoque/produtos?id=new");
  });
});
