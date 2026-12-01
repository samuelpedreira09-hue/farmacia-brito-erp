import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fail, ok, type ProductSearchHit } from "@/lib/contracts";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= function scrollIntoView() {};

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/providers", () => ({
  useTheme: () => ({ theme: "light", toggleTheme: vi.fn() }),
}));

const search = vi.fn();
vi.mock("@/lib/ui/api", () => ({
  callAction: (name: string, input?: unknown) => {
    if (name !== "products.search") throw new Error(`action inesperada: ${name}`);
    return search(input);
  },
  isMocked: () => false,
}));

const { CommandPalette } = await import("@/components/shell/command-palette");

const HIT: ProductSearchHit = {
  id: "10000000-0000-4000-8000-000000000001",
  ean: "7891234567895",
  name: "Estomazil 5g",
  active_ingredient: "Bicarbonato de sódio",
  presentation: "Pó efervescente",
  classification: "free",
  sellable_balance: 10,
  sale_price: 4.5,
};

beforeEach(() => {
  search.mockReset();
});
afterEach(cleanup);

function renderOpenPalette() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MotionConfig reducedMotion="always">
        <LazyMotion features={domAnimation}>
          <CommandPalette open onOpenChange={vi.fn()} />
        </LazyMotion>
      </MotionConfig>
    </QueryClientProvider>,
  );
}

describe("CommandPalette — estados da busca de produtos", () => {
  it("não chama a action com termo vazio e mantém a navegação", () => {
    renderOpenPalette();
    expect(search).not.toHaveBeenCalled();
    expect(screen.getByText("Telas do sistema")).toBeInTheDocument();
  });

  it("mostra a mensagem do ActionResult de falha, oferece tentar novamente e mantém a navegação", async () => {
    const user = userEvent.setup();
    search
      .mockResolvedValueOnce(fail("INTERNAL", "Serviço de busca indisponível."))
      .mockResolvedValueOnce(ok([HIT]));
    renderOpenPalette();

    await user.click(screen.getByRole("combobox"));
    await user.paste("est");

    expect(await screen.findByRole("alert")).toHaveTextContent("Serviço de busca indisponível.");
    // Navegação continua disponível durante o erro.
    expect(screen.getByRole("option", { name: /estoque\/produtos/i })).toBeInTheDocument();

    await user.click(screen.getByRole("option", { name: /tentar novamente/i }));
    expect(await screen.findByText("Estomazil 5g")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("mostra mensagem genérica em pt-BR quando o queryFn lança", async () => {
    const user = userEvent.setup();
    search.mockRejectedValue(new TypeError("Failed to fetch"));
    renderOpenPalette();

    await user.click(screen.getByRole("combobox"));
    await user.paste("est");

    expect(await screen.findByRole("alert")).toHaveTextContent(/não foi possível buscar produtos/i);
    expect(screen.queryByText(/failed to fetch/i)).not.toBeInTheDocument();
  });

  it("mostra estado vazio de produtos sem esconder as telas", async () => {
    const user = userEvent.setup();
    search.mockResolvedValue(ok([]));
    renderOpenPalette();

    await user.click(screen.getByRole("combobox"));
    await user.paste("est");

    expect(await screen.findByText(/nenhum produto encontrado para “est”/i)).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /estoque\/produtos/i })).toBeInTheDocument();
  });

  it("mostra 'Buscando produtos' enquanto a action não responde", async () => {
    const user = userEvent.setup();
    search.mockReturnValue(new Promise(() => {}));
    renderOpenPalette();

    await user.type(screen.getByRole("combobox"), "e");

    await waitFor(() => expect(screen.getByText("Buscando produtos...")).toBeInTheDocument());
    expect(screen.queryByText(/nenhum produto encontrado/i)).not.toBeInTheDocument();
  });
});
