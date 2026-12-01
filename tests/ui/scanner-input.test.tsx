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

  it("repassa ao onScan só os dígitos quando o código vem com hífen ou espaço", async () => {
    const user = userEvent.setup();
    const onScan = vi.fn();

    renderWithMotion(<ScannerInput onScan={onScan} />);

    const input = screen.getByRole("textbox", { name: /leitor de código de barras/i });
    await user.type(input, "789-1234 567895{Enter}");

    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan.mock.calls[0]?.[0]).toBe("7891234567895");
  });

  it("rejeita código com letras mesmo que os dígitos formem um EAN válido", async () => {
    const user = userEvent.setup();
    const onScan = vi.fn();
    const onInvalidScan = vi.fn();

    renderWithMotion(<ScannerInput onScan={onScan} onInvalidScan={onInvalidScan} />);

    const input = screen.getByRole("textbox", { name: /leitor de código de barras/i });
    await user.type(input, "ABC7891234567895{Enter}");

    expect(onScan).not.toHaveBeenCalled();
    expect(onInvalidScan).toHaveBeenCalledTimes(1);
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
