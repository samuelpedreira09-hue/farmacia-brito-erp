import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, NfeDraft, NfeImportItem } from "@/lib/contracts";

const callAction = vi.fn<(name: string, input?: unknown) => Promise<ActionResult<unknown>>>();
vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => callAction(name, input),
  isMocked: () => false,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { NfeReview } = await import("@/components/entries/nfe-review");

const IMPORT_ID = "50000000-0000-4000-8000-000000000001";
const DIPIRONA = { id: "10000000-0000-4000-8000-000000000001", name: "Dipirona Monoidratada 500mg", ean: "7891058000110", presentation: "10 comprimidos", classification: "free" as const };
const OMEPRAZOL = { id: "10000000-0000-4000-8000-000000000007", name: "Omeprazol 20mg", ean: "7896112100782", presentation: "28 cápsulas", classification: "free" as const, active_ingredient: "Omeprazol", sellable_balance: 70, sale_price: 21.9 };

const item = (n: number, over: Partial<NfeImportItem> = {}): NfeImportItem => ({
  id: `60000000-0000-4000-8000-00000000000${n}`,
  nfe_import_id: IMPORT_ID,
  item_number: n,
  supplier_code: `C${n}`,
  description: `ITEM ${n}`,
  ean: null,
  ncm: "30049099",
  quantity: 10,
  unit_cost: 5,
  lot_number: `L${n}`,
  manufactured_on: "2026-01-10",
  expires_on: "2027-06-30",
  anvisa_registry: null,
  pmc: 20,
  matched_product_id: null,
  units_per_package: 1,
  ...over,
});

const DRAFT: NfeDraft = {
  import: {
    id: IMPORT_ID,
    access_key: "2".repeat(44),
    number: "12345",
    series: "1",
    issued_at: "2026-11-28T10:00:00-03:00",
    supplier_cnpj: "10000000000064",
    supplier_id: null,
    total_amount: 150,
    xml_storage_path: null,
    parsed: null,
    status: "draft",
    created_by: "00000000-0000-4000-8000-000000000004",
    created_at: "2026-12-01T09:00:00-03:00",
    confirmed_by: null,
    confirmed_at: null,
  },
  supplier: { id: null, cnpj: "10000000000064", legal_name: "Distribuidora Nordeste Farma Ltda", exists: false },
  items: [
    // 1: sugestão por EAN, caixa com 20 un.
    { item: item(1, { description: "DIPIRONA 500MG CX 20", ean: DIPIRONA.ean, units_per_package: 20 }), suggested_product: DIPIRONA, match: "ean" },
    // 2: sem sugestão e sem lote/validade (SEM GTIN, sem rastro)
    { item: item(2, { description: "OMEPRAZOL 20MG CX 28", lot_number: null, expires_on: null, manufactured_on: null }), suggested_product: null, match: null },
  ],
};

function renderReview() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NfeReview draft={DRAFT} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

const itemCard = (n: number) => screen.getByRole("listitem", { name: new RegExp(`^Item ${n}:`) });

beforeEach(() => {
  callAction.mockReset();
  callAction.mockImplementation(async (name) => {
    if (name === "products.search") return { ok: true, data: [OMEPRAZOL] };
    if (name === "catalog.listManufacturers") return { ok: true, data: [{ id: "30000000-0000-4000-8000-000000000006", label: "Neo Química" }] };
    if (name === "nfe.confirm") {
      return { ok: true, data: { import: { ...DRAFT.import, status: "confirmed" }, entries: [{ movement: { quantity: 200 } }, { movement: { quantity: 10 } }], created_product_ids: [] } };
    }
    return { ok: false, error: { code: "INTERNAL", message: "inesperado" } };
  });
});
afterEach(cleanup);

describe("Conferência da NF-e", () => {
  it("Confirmar fica bloqueado até todos os itens estarem decididos e válidos", async () => {
    const user = userEvent.setup();
    renderReview();
    const confirm = screen.getByRole("button", { name: "Confirmar entrada" });
    expect(confirm).toBeDisabled();
    expect(screen.getByText(/de 2 itens prontos/)).toHaveTextContent("1 de 2 itens prontos · 1 sem produto decidido");
    expect(within(itemCard(2)).getByText("Sem sugestão")).toBeInTheDocument();
    expect(itemCard(2)).toHaveAttribute("data-decided", "false");

    // Escolhe produto existente pela busca: ainda faltam lote e validade.
    const card2 = itemCard(2);
    const search = within(card2).getByRole("searchbox", { name: "Buscar produto do cadastro" });
    await user.clear(search);
    await user.type(search, "omep");
    await user.click(await within(card2).findByRole("button", { name: /Omeprazol 20mg/ }));
    expect(within(card2).getByText("Escolhido na busca:")).toBeInTheDocument();
    expect(confirm).toBeDisabled();
    expect(within(card2).getByText("Informe o lote")).toBeInTheDocument();

    await user.type(within(card2).getByLabelText(/^Lote/), "OME-9");
    await user.type(within(card2).getByLabelText(/^Validade/), "31/02/2027");
    expect(within(card2).getByText("Data inválida. Use dd/mm/aaaa")).toBeInTheDocument();
    expect(confirm).toBeDisabled();

    await user.clear(within(card2).getByLabelText(/^Validade/));
    await user.type(within(card2).getByLabelText(/^Validade/), "30092027");
    expect(within(card2).getByLabelText(/^Validade/)).toHaveValue("30/09/2027");
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(screen.getByText(/de 2 itens prontos/)).toHaveTextContent("2 de 2 itens prontos");
  });

  it("unidades por embalagem: total = quantidade × fator, valida 1–10.000 e vai no confirm", async () => {
    const user = userEvent.setup();
    renderReview();
    const card1 = itemCard(1);
    const units = within(card1).getByLabelText("Unidades por embalagem");
    expect(units).toHaveValue("20");
    expect(within(card1).getByText("Sugerido pela nota: 20")).toBeInTheDocument();
    expect(card1.querySelector("[data-slot=nfe-total-units]")).toHaveTextContent("10 × 20 = 200 un.");

    await user.clear(units);
    await user.type(units, "0");
    expect(within(card1).getByText("Unidades por embalagem: inteiro de 1 a 10.000")).toBeInTheDocument();
    expect(card1.querySelector("[data-slot=nfe-total-units]")).toHaveTextContent("—");
    await user.clear(units);
    await user.type(units, "1,5");
    expect(within(card1).getByText("Unidades por embalagem: inteiro de 1 a 10.000")).toBeInTheDocument();
    await user.clear(units);
    await user.type(units, "24");
    expect(card1.querySelector("[data-slot=nfe-total-units]")).toHaveTextContent("10 × 24 = 240 un.");

    // Item 2: cadastrar novo produto (mini-formulário pré-preenchido pela nota).
    const card2 = itemCard(2);
    await user.click(within(card2).getByRole("button", { name: "Cadastrar novo" }));
    expect(within(card2).getByLabelText(/^Nome comercial/)).toHaveValue("OMEPRAZOL 20MG CX 28");
    expect(within(card2).getByLabelText("PMC (R$)")).toHaveValue("20,00");
    await user.type(within(card2).getByLabelText("Princípio ativo (DCB)"), "Omeprazol");
    await user.type(within(card2).getByLabelText("Apresentação"), "28 cápsulas");
    await user.selectOptions(await within(card2).findByLabelText("Laboratório"), "30000000-0000-4000-8000-000000000006");
    await user.type(within(card2).getByLabelText("Preço de venda (R$)"), "25,00");
    expect(within(card2).getByText("Preço de venda não pode passar do PMC")).toBeInTheDocument();
    await user.clear(within(card2).getByLabelText("Preço de venda (R$)"));
    await user.type(within(card2).getByLabelText("Preço de venda (R$)"), "18,90");
    await user.type(within(card2).getByLabelText(/^Lote/), "OME-9");
    await user.type(within(card2).getByLabelText(/^Validade/), "30/09/2027");

    const confirm = screen.getByRole("button", { name: "Confirmar entrada" });
    await waitFor(() => expect(confirm).toBeEnabled());
    await user.click(confirm);

    await screen.findByText("NF-e 12345 confirmada");
    expect(callAction).toHaveBeenCalledWith("nfe.confirm", {
      import_id: IMPORT_ID,
      items: [
        { item_id: DRAFT.items[0]!.item.id, product_id: DIPIRONA.id, lot_number: "L1", expires_on: "2027-06-30", manufactured_on: "2026-01-10", units_per_package: 24 },
        {
          item_id: DRAFT.items[1]!.item.id,
          new_product: {
            name: "OMEPRAZOL 20MG CX 28",
            active_ingredient: "Omeprazol",
            presentation: "28 cápsulas",
            manufacturer_id: "30000000-0000-4000-8000-000000000006",
            ncm: "30049099",
            classification: "free",
            sale_price: 18.9,
            pmc: 20,
            min_stock: 0,
          },
          lot_number: "OME-9",
          expires_on: "2027-09-30",
          units_per_package: 1,
        },
      ],
    });
  });

  it("duplo clique em Confirmar entrada → um único nfe.confirm", async () => {
    let resolveConfirm: (v: ActionResult<unknown>) => void = () => {};
    callAction.mockImplementation(async (name) => {
      if (name === "nfe.confirm") return new Promise<ActionResult<unknown>>((r) => (resolveConfirm = r));
      return { ok: true, data: [] };
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <NfeReview draft={{ ...DRAFT, items: [DRAFT.items[0]!] }} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    const confirmButton = screen.getByRole("button", { name: "Confirmar entrada" });
    act(() => {
      fireEvent.click(confirmButton);
      fireEvent.click(confirmButton);
    });
    await waitFor(() => expect(callAction.mock.calls.filter(([n]) => n === "nfe.confirm")).toHaveLength(1));
    resolveConfirm({ ok: true, data: { import: { ...DRAFT.import, status: "confirmed" }, entries: [{ movement: { quantity: 200 } }], created_product_ids: [] } });
    await screen.findByText("NF-e 12345 confirmada");
    expect(callAction.mock.calls.filter(([n]) => n === "nfe.confirm")).toHaveLength(1);
  });

  it("fabricação depois da validade é recusada", async () => {
    const user = userEvent.setup();
    renderReview();
    const card1 = itemCard(1);
    const fab = within(card1).getByLabelText("Fabricação");
    await user.clear(fab);
    await user.type(fab, "01/01/2028");
    expect(within(card1).getByText("Fabricação deve ser anterior à validade")).toBeInTheDocument();
  });

  it("erro do confirm aparece em pt-BR e Cancelar rascunho pede confirmação", async () => {
    const user = userEvent.setup();
    callAction.mockImplementation(async (name) => {
      if (name === "nfe.confirm") return { ok: false, error: { code: "CONFLICT", message: "Esta NF-e já foi confirmada." } };
      if (name === "nfe.cancel") return { ok: true, data: { ...DRAFT.import, status: "cancelled" } };
      return { ok: true, data: [] };
    });
    const onlyFirst: NfeDraft = { ...DRAFT, items: [DRAFT.items[0]!] };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onClose = vi.fn();
    render(
      <QueryClientProvider client={client}>
        <NfeReview draft={onlyFirst} onClose={onClose} />
      </QueryClientProvider>,
    );
    await user.click(screen.getByRole("button", { name: "Confirmar entrada" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Esta NF-e já foi confirmada.");

    await user.click(screen.getByRole("button", { name: "Cancelar rascunho" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Cancelar o rascunho desta NF-e?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancelar rascunho" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(callAction).toHaveBeenCalledWith("nfe.cancel", { id: IMPORT_ID });
  });
});
