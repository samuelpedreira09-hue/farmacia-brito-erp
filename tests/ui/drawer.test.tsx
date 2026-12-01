import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Drawer } from "@/components/drawer";

afterEach(cleanup);

function Harness() {
  const [open, setOpen] = useState(false);
  const [ticks, setTicks] = useState(0);
  return (
    <MotionConfig reducedMotion="always">
      <LazyMotion features={domAnimation}>
        <button type="button" onClick={() => setOpen(true)}>
          Abrir detalhes
        </button>
        <button type="button">Fora do painel</button>
        {/* onOpenChange inline: nova referência a cada render, como na vitrine. */}
        <Drawer open={open} onOpenChange={(next) => setOpen(next)} title="Lote LOT-2401A">
          <p>Renders: {ticks}</p>
          <button type="button" onClick={() => setTicks((t) => t + 1)}>
            Atualizar conteúdo
          </button>
          <input aria-label="Observação" />
        </Drawer>
      </LazyMotion>
    </MotionConfig>
  );
}

describe("Drawer — foco modal", () => {
  it("contém Tab/Shift+Tab, Esc fecha e devolve o foco à origem", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const trigger = screen.getByRole("button", { name: "Abrir detalhes" });
    await user.click(trigger);

    const dialog = await screen.findByRole("dialog", { name: "Lote LOT-2401A" });
    const close = screen.getByRole("button", { name: "Fechar painel" });
    const observation = screen.getByRole("textbox", { name: "Observação" });
    await waitFor(() => expect(close).toHaveFocus());

    await user.tab({ shift: true });
    expect(observation).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("rerender com callback inline não move o foco que está no conteúdo", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: "Abrir detalhes" }));
    await screen.findByRole("dialog");

    const update = screen.getByRole("button", { name: "Atualizar conteúdo" });
    update.focus();
    await user.keyboard("{Enter}");
    await user.keyboard("{Enter}");

    expect(screen.getByText("Renders: 2")).toBeInTheDocument();
    expect(update).toHaveFocus();

    // Fechar depois dos rerenders ainda devolve o foco à origem.
    await user.click(screen.getByRole("button", { name: "Fechar painel" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Abrir detalhes" })).toHaveFocus(),
    );
  });
});
