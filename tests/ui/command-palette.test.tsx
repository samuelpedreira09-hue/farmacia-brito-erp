import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

// jsdom não implementa APIs usadas pelo cmdk.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= function scrollIntoView() {};

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/providers", () => ({
  useTheme: () => ({ theme: "light", toggleTheme: vi.fn() }),
}));

const { CommandPalette } = await import("@/components/shell/command-palette");

afterEach(() => {
  cleanup();
  push.mockReset();
});

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir paleta
      </button>
      <button type="button">Outro botão do shell</button>
      <CommandPalette open={open} onOpenChange={setOpen} />
    </>
  );
}

function renderPalette() {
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

describe("CommandPalette — foco de diálogo modal", () => {
  it("foca o campo ao abrir, contém Tab/Shift+Tab e Esc devolve o foco à origem", async () => {
    const user = userEvent.setup();
    renderPalette();

    const trigger = screen.getByRole("button", { name: "Abrir paleta" });
    await user.click(trigger);

    const dialog = await screen.findByRole("dialog", { name: /paleta de comandos/i });
    const input = screen.getByRole("combobox");
    await waitFor(() => expect(input).toHaveFocus());

    await user.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.tab({ shift: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(screen.getByRole("button", { name: "Outro botão do shell" })).not.toHaveFocus();

    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: /paleta de comandos/i })).not.toBeInTheDocument(),
    );
    expect(trigger).toHaveFocus();
  });

  it("abre por Ctrl+K a partir de um campo e devolve o foco a ele ao fechar", async () => {
    const user = userEvent.setup();
    renderPalette();

    const other = screen.getByRole("button", { name: "Outro botão do shell" });
    other.focus();
    await user.keyboard("{Control>}k{/Control}");
    await screen.findByRole("dialog", { name: /paleta de comandos/i });
    await waitFor(() => expect(screen.getByRole("combobox")).toHaveFocus());

    await user.keyboard("{Escape}");
    await waitFor(() => expect(other).toHaveFocus());
  });
});
