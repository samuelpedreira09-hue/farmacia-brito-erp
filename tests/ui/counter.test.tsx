import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, domAnimation } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, ProductClass } from "@/lib/contracts";

const callAction = vi.fn<(name: string, input?: unknown) => Promise<ActionResult<unknown>>>();
vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => callAction(name, input),
  isMocked: () => false,
}));
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({ toast: { success: (m: string) => toastSuccess(m), error: vi.fn(), info: vi.fn() } }));

const { CounterView, addToCart, cartTotal, PRESCRIPTION_MESSAGE } = await import("@/components/counter/counter-view");
const { dispatchProductPicked } = await import("@/lib/ui/product-picked");

const product = (ean: string, name: string, classification: ProductClass = "free", sale_price: number | null = 6.9, sellable = 50) => ({
  id: `10000000-0000-4000-8000-${ean.slice(-12)}`,
  ean,
  name,
  active_ingredient: null,
  manufacturer_id: null,
  presentation: "cx",
  anvisa_registry: null,
  ncm: null,
  classification,
  controlled_list: classification === "controlled" ? "B1" : null,
  cost_price: 1,
  sale_price,
  pmc: 20,
  min_stock: 0,
  location_aisle: null,
  location_shelf: null,
  active: true,
  created_at: "2026-10-01T12:00:00-03:00",
  updated_at: "2026-10-01T12:00:00-03:00",
  stock: { product_id: "x", total_balance: sellable, sellable_balance: sellable, next_expiry: null, min_stock: 0, below_min: false },
});

const CATALOG = {
  "7891058000110": product("7891058000110", "Dipirona 500mg", "free", 6.9),
  "7896004712345": product("7896004712345", "Amoxicilina 500mg", "antimicrobial", 34.5),
  "7896226500126": product("7896226500126", "Rivotril 2mg", "controlled", 32.9),
  "7897705201237": product("7897705201237", "Ozempic 1mg", "glp1", 1099.9),
  "7896112100782": product("7896112100782", "Omeprazol 20mg", "free", 21.9, 2),
} as Record<string, ReturnType<typeof product>>;

function renderCounter() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LazyMotion features={domAnimation}>
        <CounterView />
      </LazyMotion>
    </QueryClientProvider>,
  );
}

const scanner = () => screen.getByRole("textbox", { name: /Leitor de código de barras/ });
async function scan(user: ReturnType<typeof userEvent.setup>, ean: string) {
  await user.click(scanner());
  await user.keyboard(`${ean}{Enter}`);
}

beforeEach(() => {
  callAction.mockReset();
  toastSuccess.mockReset();
  callAction.mockImplementation(async (name, input) => {
    if (name === "products.getByEan") return { ok: true, data: CATALOG[(input as { ean: string }).ean] ?? null };
    if (name === "sales.register") return { ok: true, data: { sale: { total_amount: 35.7 }, items: [], movements: [] } };
    return { ok: false, error: { code: "INTERNAL", message: "inesperado" } };
  });
});
afterEach(cleanup);

describe("Balcão", () => {
  it("leitura dupla do mesmo EAN soma a quantidade (não duplica a linha)", async () => {
    const user = userEvent.setup();
    renderCounter();
    expect(scanner()).toHaveFocus();
    await scan(user, "7891058000110");
    await scan(user, "7891058000110");
    await waitFor(() => expect(screen.getByRole("spinbutton", { name: "Quantidade de Dipirona 500mg" })).toHaveValue(2));
    expect(within(screen.getByRole("list", { name: "Carrinho" })).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText((_, el) => el?.getAttribute("data-slot") === "cart-total")).toHaveTextContent("R$ 13,80");
  });

  it.each([
    ["7896226500126", "Rivotril 2mg"],
    ["7896004712345", "Amoxicilina 500mg"],
    ["7897705201237", "Ozempic 1mg"],
  ])("controlado/antimicrobiano/GLP-1 (%s) é bloqueado com aviso e não entra no carrinho", async (ean, name) => {
    const user = userEvent.setup();
    renderCounter();
    await scan(user, ean);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(PRESCRIPTION_MESSAGE);
    expect(alert).toHaveTextContent(`${name} não entra na venda do balcão.`);
    expect(screen.queryByRole("list", { name: "Carrinho" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Finalizar venda/ })).toBeDisabled();
  });

  it("F9 finaliza com os itens do carrinho, limpa e devolve o foco ao scanner", async () => {
    const user = userEvent.setup();
    renderCounter();
    await scan(user, "7891058000110");
    await scan(user, "7891058000110");
    await scan(user, "7896112100782");
    await screen.findByRole("spinbutton", { name: "Quantidade de Omeprazol 20mg" });

    await user.keyboard("{F9}");
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(expect.stringMatching(/^Venda registrada · R\$\s35,70$/)));
    expect(callAction).toHaveBeenCalledWith("sales.register", {
      items: [
        { product_id: CATALOG["7891058000110"]!.id, quantity: 2 },
        { product_id: CATALOG["7896112100782"]!.id, quantity: 1 },
      ],
    });
    expect(await screen.findByText("Carrinho vazio. Bipe o primeiro produto.")).toBeInTheDocument();
    await waitFor(() => expect(scanner()).toHaveFocus());
  });

  it("erro da venda aparece em pt-BR e mantém o carrinho", async () => {
    const user = userEvent.setup();
    callAction.mockImplementation(async (name, input) => {
      if (name === "products.getByEan") return { ok: true, data: CATALOG[(input as { ean: string }).ean] ?? null };
      return { ok: false, error: { code: "INSUFFICIENT_STOCK", message: "Saldo insuficiente para Dipirona 500mg." } };
    });
    renderCounter();
    await scan(user, "7891058000110");
    await screen.findByRole("spinbutton", { name: "Quantidade de Dipirona 500mg" });
    await user.keyboard("{F9}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Saldo insuficiente para Dipirona 500mg.");
    expect(screen.getByRole("spinbutton", { name: "Quantidade de Dipirona 500mg" })).toHaveValue(1);
  });

  it("produto escolhido na paleta (Ctrl+K) entra no carrinho; GLP-1 da paleta também é bloqueado", async () => {
    renderCounter();
    const hit = { id: "p-1", ean: null, name: "Losartana 50mg", active_ingredient: "Losartana", presentation: "30 comp", classification: "free" as const, sellable_balance: 10, sale_price: 23.9 };
    let notConsumed = true;
    act(() => {
      notConsumed = dispatchProductPicked(hit);
    });
    expect(notConsumed).toBe(false);
    expect(await screen.findByRole("spinbutton", { name: "Quantidade de Losartana 50mg" })).toHaveValue(1);

    act(() => {
      dispatchProductPicked({ ...hit, id: "p-2", name: "Mounjaro 5mg", classification: "glp1" });
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(PRESCRIPTION_MESSAGE);
  });

  it("sem saldo vendável suficiente não soma", async () => {
    const user = userEvent.setup();
    renderCounter();
    await scan(user, "7896112100782");
    await scan(user, "7896112100782");
    await scan(user, "7896112100782");
    expect(await screen.findByRole("alert")).toHaveTextContent("Saldo vendável insuficiente de Omeprazol 20mg.");
    expect(screen.getByRole("spinbutton", { name: "Quantidade de Omeprazol 20mg" })).toHaveValue(2);
  });
});

describe("Balcão — venda única (guard síncrono)", () => {
  async function cartWithOneItem() {
    const user = userEvent.setup();
    let resolveSale: (v: ActionResult<unknown>) => void = () => {};
    callAction.mockImplementation(async (name, input) => {
      if (name === "products.getByEan") return { ok: true, data: CATALOG[(input as { ean: string }).ean] ?? null };
      if (name === "sales.register") return new Promise<ActionResult<unknown>>((r) => (resolveSale = r));
      return { ok: false, error: { code: "INTERNAL", message: "inesperado" } };
    });
    renderCounter();
    await scan(user, "7891058000110");
    await screen.findByRole("spinbutton", { name: "Quantidade de Dipirona 500mg" });
    return { user, resolve: () => resolveSale({ ok: true, data: { sale: { total_amount: 6.9 }, items: [], movements: [] } }) };
  }
  const saleCalls = () => callAction.mock.calls.filter(([n]) => n === "sales.register").length;

  it("dois F9 no mesmo tick → uma única chamada a sales.register", async () => {
    const { resolve } = await cartWithOneItem();
    act(() => {
      fireEvent.keyDown(window, { key: "F9" });
      fireEvent.keyDown(window, { key: "F9" });
    });
    await waitFor(() => expect(saleCalls()).toBe(1));
    await act(async () => resolve());
    expect(saleCalls()).toBe(1);
  });

  it("duplo clique em Finalizar (mesmo tick) → uma única chamada", async () => {
    const { resolve } = await cartWithOneItem();
    const button = screen.getByRole("button", { name: /Finalizar venda/ });
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await waitFor(() => expect(saleCalls()).toBe(1));
    await act(async () => resolve());
    expect(saleCalls()).toBe(1);
  });

  it("F9 com repeat (tecla segurada) é ignorado", async () => {
    await cartWithOneItem();
    act(() => {
      fireEvent.keyDown(window, { key: "F9", repeat: true });
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(saleCalls()).toBe(0);
  });

  it("depois que a venda termina, o guard libera a próxima", async () => {
    const { user, resolve } = await cartWithOneItem();
    act(() => {
      fireEvent.keyDown(window, { key: "F9" });
    });
    await waitFor(() => expect(saleCalls()).toBe(1));
    await act(async () => resolve());
    await screen.findByText("Carrinho vazio. Bipe o primeiro produto.");
    await scan(user, "7891058000110");
    await screen.findByRole("spinbutton", { name: "Quantidade de Dipirona 500mg" });
    act(() => {
      fireEvent.keyDown(window, { key: "F9" });
    });
    await waitFor(() => expect(saleCalls()).toBe(2));
  });
});

describe("addToCart / cartTotal", () => {
  const base = { id: "a", name: "A", ean: null, presentation: null, classification: "free" as ProductClass, sale_price: 0.1, sellable_balance: 5 };
  it("sem preço é recusado e o total arredonda centavos", () => {
    expect(addToCart([], { ...base, sale_price: null })).toEqual({ ok: false, reason: "no_price" });
    let cart = [] as Parameters<typeof cartTotal>[0];
    for (let i = 0; i < 3; i++) {
      const r = addToCart(cart, base);
      if (r.ok) cart = r.cart;
    }
    expect(cartTotal(cart)).toBe(0.3);
  });
});
