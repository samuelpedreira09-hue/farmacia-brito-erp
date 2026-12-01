import { describe, expect, it } from "vitest";
import { planFefo } from "@/server/stock/fefo";

const today = "2026-12-01";
const base = { expires_on: today, created_at: "2026-11-01T12:00:00Z", balance: 2 };
const lot = (id: string, fields: Partial<typeof base> = {}) => ({
  ...base, ...fields, id, lot_number: id,
});

describe("FEFO", () => {
  it("vende no dia do vencimento e exclui lotes vencidos ou sem saldo", () => {
    const result = planFefo([
      lot("vencido", { expires_on: "2026-11-30" }),
      lot("hoje"),
      lot("zero", { balance: 0 }),
    ], 3, today);
    expect(result).toEqual({
      allocations: [{ lot_id: "hoje", lot_number: "hoje", expires_on: today, available: 2, quantity: 2 }],
      allocated: 2,
      shortfall: 1,
    });
  });

  it("ordena por validade, criação e número e divide a quantidade entre lotes", () => {
    const result = planFefo([
      lot("A-amanhã", { expires_on: "2026-12-02" }),
      lot("B"),
      lot("A"),
      lot("C", { created_at: "2026-11-01T12:00:00+01:00" }),
    ], 5, today);
    expect(result.allocations.map(({ lot_id, quantity }) => [lot_id, quantity])).toEqual([
      ["C", 2], ["A", 2], ["B", 1],
    ]);
    expect(result.shortfall).toBe(0);
  });
});
