import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LazyMotion, domAnimation } from "motion/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScannerInput } from "@/components/scanner-input";

afterEach(cleanup);

function renderWithMotion(ui: React.ReactElement) {
  return render(<LazyMotion features={domAnimation}>{ui}</LazyMotion>);
}

describe("ScannerInput", () => {
  it("aceita EAN-13 válido e chama onScan", async () => {
    const user = userEvent.setup();
    const onScan = vi.fn();
    const onInvalidScan = vi.fn();

    renderWithMotion(
      <ScannerInput onScan={onScan} onInvalidScan={onInvalidScan} />,
    );

    const input = screen.getByRole("textbox", { name: /leitor de código de barras/i });
    await user.type(input, "7891234567895{Enter}");

    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan.mock.calls[0]?.[0]).toBe("7891234567895");
    expect(onInvalidScan).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("rejeita EAN inválido, exibe erro em pt-BR e chama onInvalidScan", async () => {
    const user = userEvent.setup();
    const onScan = vi.fn();
    const onInvalidScan = vi.fn();

    renderWithMotion(
      <ScannerInput onScan={onScan} onInvalidScan={onInvalidScan} />,
    );

    const input = screen.getByRole("textbox", { name: /leitor de código de barras/i });
    await user.type(input, "7891234567890{Enter}");

    expect(onScan).not.toHaveBeenCalled();
    expect(onInvalidScan).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toHaveTextContent(/código de barras inválido/i);
  });
});
