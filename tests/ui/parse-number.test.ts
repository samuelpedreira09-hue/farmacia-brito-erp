import { describe, expect, it } from "vitest";
import { formatMoneyInput, INTEGER_FORMAT_MESSAGE, MONEY_FORMAT_MESSAGE, parseIntegerBR, parseMoneyBR } from "@/lib/ui/parse-number";

describe("parseMoneyBR", () => {
  it.each([
    ["12,50", 12.5],
    ["12.50", 12.5],
    ["12,5", 12.5],
    ["1.5", 1.5],
    ["12", 12],
    ["1.234,56", 1234.56],
    ["1.234", 1234],
    ["1.234.567,89", 1234567.89],
    ["R$ 1.234,56", 1234.56],
    [" 9,90 ", 9.9],
    ["0,99", 0.99],
  ])("%s → %d", (raw, expected) => {
    expect(parseMoneyBR(raw)).toEqual({ ok: true, value: expected });
  });

  it.each(["12,5,0", "1.23,45", "1,234.56", "12,505", "12.505.1", "-3", "abc", "1..2", "12.", ",5", "1 2"])(
    "recusa %j com mensagem pt-BR",
    (raw) => {
      expect(parseMoneyBR(raw)).toEqual({ ok: false, message: MONEY_FORMAT_MESSAGE });
    },
  );

  it("vazio = sem valor", () => {
    expect(parseMoneyBR("")).toEqual({ ok: true, value: undefined });
    expect(parseMoneyBR(undefined)).toEqual({ ok: true, value: undefined });
  });

  it("formatMoneyInput preenche a edição com vírgula", () => {
    expect(formatMoneyInput(12.5)).toBe("12,50");
    expect(formatMoneyInput(1099.9)).toBe("1099,90");
    expect(formatMoneyInput(null)).toBe("");
  });
});

describe("parseIntegerBR (estoque mínimo)", () => {
  it.each([
    ["10", 10],
    ["0", 0],
    ["1.500", 1500],
  ])("%s → %d", (raw, expected) => {
    expect(parseIntegerBR(raw)).toEqual({ ok: true, value: expected });
  });
  it.each(["1.5", "1,5", "10,0", "1.50", "-1", "dez"])("recusa %j", (raw) => {
    expect(parseIntegerBR(raw)).toEqual({ ok: false, message: INTEGER_FORMAT_MESSAGE });
  });
});
