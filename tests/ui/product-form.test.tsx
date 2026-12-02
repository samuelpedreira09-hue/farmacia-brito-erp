import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, Product } from "@/lib/contracts";

const callAction = vi.fn<(name: string, input?: unknown) => Promise<ActionResult<unknown>>>();
vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => callAction(name, input),
  isMocked: () => false,
}));

const { ProductForm, buildUpdatePatch, canEditPrices } = await import("@/components/products/product-form");
const { ActionError } = await import("@/lib/ui/action-error");

const MANUFACTURER = { id: "30000000-0000-4000-8000-000000000003", label: "Roche" };

const RIVOTRIL: Product = {
  id: "10000000-0000-4000-8000-000000000003",
  ean: "7896226500126",
  name: "Rivotril 2mg",
  active_ingredient: "Clonazepam",
  manufacturer_id: MANUFACTURER.id,
  presentation: "30 comprimidos",
  anvisa_registry: "1010001230033",
  ncm: "30049069",
  classification: "controlled",
  controlled_list: "B1",
  cost_price: 18.2,
  sale_price: 32.9,
  pmc: 42.9,
  min_stock: 5,
  location_aisle: "CF",
  location_shelf: "B1",
  active: true,
  created_at: "2026-10-01T12:00:00-03:00",
  updated_at: "2026-10-01T12:00:00-03:00",
};

function renderForm(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  callAction.mockReset();
  callAction.mockImplementation(async (name) =>
    name === "catalog.listManufacturers" ? { ok: true, data: [MANUFACTURER] } : { ok: false, error: { code: "INTERNAL", message: "inesperado" } },
  );
});
afterEach(cleanup);

describe("ProductForm — regras do contrato", () => {
  it("controlado exige lista; só controlado habilita a lista", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(values: unknown, active: boolean) => Promise<void>>(async () => {});
    renderForm(<ProductForm mode="create" role="admin" onSubmit={onSubmit} onCancel={vi.fn()} />);

    const list = screen.getByLabelText("Lista (Portaria 344/98)");
    expect(list).toBeDisabled();

    await user.type(screen.getByLabelText(/Nome comercial/), "Clonazepam 2mg");
    await user.selectOptions(screen.getByLabelText("Classificação"), "controlled");
    expect(list).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Cadastrar produto" }));

    expect(await screen.findByText("Controlado exige a lista da Portaria 344/98 (e só controlado tem lista)")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.selectOptions(list, "B1");
    await user.click(screen.getByRole("button", { name: "Cadastrar produto" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ name: "Clonazepam 2mg", classification: "controlled", controlled_list: "B1" });

    // Voltar para livre limpa e desabilita a lista.
    await user.selectOptions(screen.getByLabelText("Classificação"), "free");
    expect(list).toBeDisabled();
    expect(list).toHaveValue("");
  });

  it("preço de venda acima do PMC é recusado em pt-BR", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(values: unknown, active: boolean) => Promise<void>>(async () => {});
    renderForm(<ProductForm mode="create" role="stock_keeper" onSubmit={onSubmit} onCancel={vi.fn()} />);

    await user.type(screen.getByLabelText(/Nome comercial/), "Dipirona 500mg");
    await user.type(screen.getByLabelText("Preço de venda"), "12,50");
    await user.type(screen.getByLabelText("PMC"), "9,90");
    await user.click(screen.getByRole("button", { name: "Cadastrar produto" }));

    expect(await screen.findByText("Preço de venda não pode passar do PMC")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Preço de venda"));
    await user.type(screen.getByLabelText("Preço de venda"), "9,90");
    await user.click(screen.getByRole("button", { name: "Cadastrar produto" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ sale_price: 9.9, pmc: 9.9 });
  });

  it("na edição, quem não é admin vê os preços bloqueados com aviso", async () => {
    renderForm(<ProductForm mode="edit" product={RIVOTRIL} role="pharmacist" onSubmit={vi.fn()} onCancel={vi.fn()} />);
    for (const label of ["Custo", "Preço de venda", "PMC"]) expect(screen.getByLabelText(label)).toBeDisabled();
    expect(screen.getByText("Só o administrador/gerente altera preços.")).toBeInTheDocument();
    expect(canEditPrices("pharmacist", "edit")).toBe(false);
    expect(canEditPrices("admin", "edit")).toBe(true);
    expect(canEditPrices("stock_keeper", "create")).toBe(true);
  });

  it("admin edita preços normalmente", () => {
    renderForm(<ProductForm mode="edit" product={RIVOTRIL} role="admin" onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByLabelText("Preço de venda")).toBeEnabled();
    expect(screen.queryByText("Só o administrador/gerente altera preços.")).not.toBeInTheDocument();
  });

  it("mostra fieldErrors e a mensagem do servidor (ex.: EAN duplicado)", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => {
      throw new ActionError({ code: "CONFLICT", message: "Já existe produto com este EAN.", fieldErrors: { ean: ["EAN já cadastrado"] } });
    });
    renderForm(<ProductForm mode="create" role="admin" onSubmit={onSubmit} onCancel={vi.fn()} />);

    await user.type(screen.getByLabelText(/Nome comercial/), "Dipirona 500mg");
    await user.type(screen.getByLabelText("Código de barras (EAN)"), "7891058000110");
    await user.click(screen.getByRole("button", { name: "Cadastrar produto" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Já existe produto com este EAN.");
    expect(screen.getByText("EAN já cadastrado")).toBeInTheDocument();
    expect(screen.getByLabelText("Código de barras (EAN)")).toHaveAttribute("aria-invalid", "true");
  });
});

describe("ProductForm — números em pt-BR (criação e edição)", () => {
  async function createWith(fields: Record<string, string>) {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(values: unknown, active: boolean) => Promise<void>>(async () => {});
    renderForm(<ProductForm mode="create" role="admin" onSubmit={onSubmit} onCancel={vi.fn()} />);
    await user.type(screen.getByLabelText(/Nome comercial/), "Dipirona 500mg");
    for (const [label, value] of Object.entries(fields)) {
      const input = screen.getByLabelText(label);
      await user.clear(input);
      await user.type(input, value);
    }
    await user.click(screen.getByRole("button", { name: "Cadastrar produto" }));
    return { user, onSubmit };
  }

  it.each([
    ["12,50", 12.5],
    ["12.50", 12.5],
    ["1.234,56", 1234.56],
  ])("criação: preço %s grava %d", async (typed, expected) => {
    const { onSubmit } = await createWith({ Custo: typed, PMC: "2.000,00" });
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ cost_price: expected, pmc: 2000 });
  });

  it("criação: preço ambíguo e mínimo 1.5 são recusados em pt-BR", async () => {
    const { onSubmit } = await createWith({ "Preço de venda": "1,234.56", "Estoque mínimo": "1.5" });
    expect(await screen.findByText("Valor inválido. Use 12,50 ou 1.234,56")).toBeInTheDocument();
    expect(screen.getByText("Informe um número inteiro (ex.: 10 ou 1.500)")).toBeInTheDocument();
    expect(screen.getByLabelText("Estoque mínimo")).toHaveAttribute("aria-invalid", "true");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("criação: mínimo 1,5 também é recusado; 1.500 vira 1500", async () => {
    const { user, onSubmit } = await createWith({ "Estoque mínimo": "1,5" });
    expect(await screen.findByText("Informe um número inteiro (ex.: 10 ou 1.500)")).toBeInTheDocument();
    await user.clear(screen.getByLabelText("Estoque mínimo"));
    await user.type(screen.getByLabelText("Estoque mínimo"), "1.500");
    await user.click(screen.getByRole("button", { name: "Cadastrar produto" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ min_stock: 1500 });
  });

  it.each([
    ["12.50", 12.5],
    ["12,50", 12.5],
    ["1.234,56", 1234.56],
  ])("edição (admin): preço %s grava %d e o campo vem com vírgula", async (typed, expected) => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(values: unknown, active: boolean) => Promise<void>>(async () => {});
    renderForm(<ProductForm mode="edit" product={{ ...RIVOTRIL, pmc: 2000 }} role="admin" onSubmit={onSubmit} onCancel={vi.fn()} />);
    const sale = screen.getByLabelText("Preço de venda");
    expect(sale).toHaveValue("32,90");
    await user.clear(sale);
    await user.type(sale, typed);
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const values = onSubmit.mock.calls[0]?.[0] as { sale_price: number };
    expect(values.sale_price).toBe(expected);
    expect(buildUpdatePatch({ ...RIVOTRIL, pmc: 2000 }, values as never, true, true)).toEqual({ id: RIVOTRIL.id, sale_price: expected });
  });

  it("edição: mínimo 1.5 é recusado e não envia", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(values: unknown, active: boolean) => Promise<void>>(async () => {});
    renderForm(<ProductForm mode="edit" product={RIVOTRIL} role="pharmacist" onSubmit={onSubmit} onCancel={vi.fn()} />);
    const min = screen.getByLabelText("Estoque mínimo");
    expect(min).toHaveValue("5");
    await user.clear(min);
    await user.type(min, "1.5");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    expect(await screen.findByText("Informe um número inteiro (ex.: 10 ou 1.500)")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("ProductForm — Unidade SNGPC (ADR-020)", () => {
  it("aparece só para controlado/antimicrobiano, com caixa por padrão, e vai no envio", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(values: unknown, active: boolean) => Promise<void>>(async () => {});
    renderForm(<ProductForm mode="create" role="admin" onSubmit={onSubmit} onCancel={vi.fn()} />);
    expect(screen.queryByLabelText("Unidade SNGPC")).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/Nome comercial/), "Amoxicilina 875mg");
    await user.selectOptions(screen.getByLabelText("Classificação"), "antimicrobial");
    const unit = screen.getByLabelText("Unidade SNGPC");
    expect(unit).toHaveValue("box");
    await user.selectOptions(unit, "bottle");
    await user.click(screen.getByRole("button", { name: "Cadastrar produto" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({ classification: "antimicrobial", sngpc_unit: "bottle" });

    await user.selectOptions(screen.getByLabelText("Classificação"), "free");
    expect(screen.queryByLabelText("Unidade SNGPC")).not.toBeInTheDocument();
  });

  it("edição de controlado mostra a unidade gravada e manda só a troca no PATCH", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(values: unknown, active: boolean) => Promise<void>>(async () => {});
    const product = { ...RIVOTRIL, sngpc_unit: "box" as const };
    renderForm(<ProductForm mode="edit" product={product} role="pharmacist" onSubmit={onSubmit} onCancel={vi.fn()} />);
    expect(screen.getByLabelText("Unidade SNGPC")).toHaveValue("box");
    await user.selectOptions(screen.getByLabelText("Unidade SNGPC"), "bottle");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(buildUpdatePatch(product, onSubmit.mock.calls[0]![0] as never, true, false)).toEqual({ id: RIVOTRIL.id, sngpc_unit: "bottle" });
  });
});

describe("buildUpdatePatch (PATCH de products.update)", () => {
  const base = {
    ...RIVOTRIL,
    ean: RIVOTRIL.ean!,
    active_ingredient: RIVOTRIL.active_ingredient!,
    manufacturer_id: RIVOTRIL.manufacturer_id!,
    presentation: RIVOTRIL.presentation!,
    anvisa_registry: RIVOTRIL.anvisa_registry!,
    ncm: RIVOTRIL.ncm!,
    controlled_list: "B1" as const,
    cost_price: 18.2,
    sale_price: 32.9,
    pmc: 42.9,
    location_aisle: "CF",
    location_shelf: "B1",
  };

  it("só manda o que mudou e nunca manda preço sem permissão", () => {
    const patch = buildUpdatePatch(RIVOTRIL, { ...base, name: "Rivotril 2mg cx", sale_price: 40 }, true, false);
    expect(patch).toEqual({ id: RIVOTRIL.id, name: "Rivotril 2mg cx" });
  });

  it("admin manda preço alterado", () => {
    expect(buildUpdatePatch(RIVOTRIL, { ...base, sale_price: 40 }, true, true)).toEqual({ id: RIVOTRIL.id, sale_price: 40 });
  });

  it("deixar de ser controlado limpa a lista com null e manda a classificação junto", () => {
    const patch = buildUpdatePatch(RIVOTRIL, { ...base, classification: "free", controlled_list: undefined }, true, false);
    expect(patch).toEqual({ id: RIVOTRIL.id, classification: "free", controlled_list: null });
  });

  it("inativar manda active: false", () => {
    expect(buildUpdatePatch(RIVOTRIL, base, false, false)).toEqual({ id: RIVOTRIL.id, active: false });
  });
});
