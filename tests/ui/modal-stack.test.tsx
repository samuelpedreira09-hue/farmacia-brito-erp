import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawer } from "@/components/drawer";
import { isAnyModalOpen } from "@/lib/ui/use-modal-focus";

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

const { CommandPalette } = await import("@/components/shell/command-palette");

afterEach(cleanup);

function Harness() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setDrawerOpen(true)}>
        Abrir detalhes
      </button>
      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen} title="Lote LOT-2401A">
        {/* Abre a paleta por prop (não por atalho) para montar os dois modais juntos. */}
        <button type="button" onClick={() => setPaletteOpen(true)}>
          Buscar outro produto
        </button>
        <input aria-label="Observação" />
      </Drawer>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </>
  );
}

function renderHarness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MotionConfig reducedMotion="always">
        <LazyMotion features={domAnimation}>
          <Harness />
        </LazyMotion>
      </MotionConfig>
    </QueryClientProvider>,
  );
}

const paletteDialog = () => screen.queryByRole("dialog", { name: /paleta de comandos/i });
const drawerDialog = () => screen.queryByRole("dialog", { name: "Lote LOT-2401A" });

describe("Pilha de modais (Drawer + paleta)", () => {
  it("Ctrl+K e F2 não abrem a paleta com o Drawer aberto", async () => {
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Abrir detalhes" }));
    await screen.findByRole("dialog", { name: "Lote LOT-2401A" });
    expect(isAnyModalOpen()).toBe(true);

    await user.keyboard("{Control>}k{/Control}");
    await user.keyboard("{F2}");
    expect(paletteDialog()).not.toBeInTheDocument();
    expect(drawerDialog()).toBeInTheDocument();
  });

  it("com os dois montados, Tab cicla só no topo, Esc fecha só o topo e o foco volta para cada origem", async () => {
    const user = userEvent.setup();
    renderHarness();

    const trigger = screen.getByRole("button", { name: "Abrir detalhes" });
    await user.click(trigger);
    const drawer = await screen.findByRole("dialog", { name: "Lote LOT-2401A" });

    const openPalette = screen.getByRole("button", { name: "Buscar outro produto" });
    await user.click(openPalette);
    const palette = await screen.findByRole("dialog", { name: /paleta de comandos/i });
    const input = screen.getByRole("combobox");
    await waitFor(() => expect(input).toHaveFocus());

    // Tab e Shift+Tab ficam na paleta (topo); o Drawer não puxa o foco.
    for (const shift of [false, true, false]) {
      await user.tab({ shift });
      expect(palette).toContainElement(document.activeElement as HTMLElement);
    }

    // Esc fecha só a paleta; o foco volta ao botão do Drawer que a abriu.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(paletteDialog()).not.toBeInTheDocument());
    expect(drawerDialog()).toBeInTheDocument();
    expect(openPalette).toHaveFocus();

    // Agora o Drawer é o topo: Tab cicla dentro dele.
    await user.tab();
    expect(drawer).toContainElement(document.activeElement as HTMLElement);
    await user.tab({ shift: true });
    expect(drawer).toContainElement(document.activeElement as HTMLElement);

    // Esc fecha o Drawer e devolve o foco à origem dele.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(drawerDialog()).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    expect(isAnyModalOpen()).toBe(false);
  });
});
