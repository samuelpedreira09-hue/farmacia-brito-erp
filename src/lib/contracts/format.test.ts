import { describe, expect, it } from "vitest";
import { formatBRL, formatDate, formatDateTime, formatQuantity, parseDateBR } from "./format";

describe("formatação pt-BR", () => {
  it("BRL", () => {
    expect(formatBRL(1234.5).replace(/\s/g, " ")).toBe("R$ 1.234,50");
  });
  it("quantidade", () => expect(formatQuantity(12345)).toBe("12.345"));
  it("data", () => expect(formatDate("2026-12-01")).toBe("01/12/2026"));
  it("data/hora no fuso da Bahia", () => expect(formatDateTime("2026-12-01T01:30:00Z")).toBe("30/11/2026, 22:30"));
  it("parse dd/MM/yyyy", () => {
    expect(parseDateBR("29/02/2028")).toBe("2028-02-29");
    expect(parseDateBR("31/02/2027")).toBeNull();
    expect(parseDateBR("2027-01-01")).toBeNull();
  });
});
