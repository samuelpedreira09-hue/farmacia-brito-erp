import { describe, expect, it } from "vitest";
import { listLotsInput, pageQuerySchema } from "@/lib/contracts";
import { isValidEan } from "@/lib/validators";
import { buildMockLots, MOCK_PRODUCTS, mockSearchProducts } from "@/lib/ui/mocks/products";

describe("mockSearchProducts — contrato products.search (ADR-011)", () => {
  it("falha com VALIDATION quando q é vazio ou só espaços", async () => {
    for (const q of ["", "   "]) {
      const res = await mockSearchProducts({ q, limit: 8 });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("VALIDATION");
        expect(res.error.message).toMatch(/digite ao menos 1 caractere/i);
      }
    }
  });

  it("falha com VALIDATION para limit acima de 50 ou parâmetro fora do formato", async () => {
    expect((await mockSearchProducts({ q: "dip", limit: 51 })).ok).toBe(false);
    expect((await mockSearchProducts("dipirona")).ok).toBe(false);
  });

  it("usa limit padrão 10 quando omitido", async () => {
    const res = await mockSearchProducts({ q: "a" });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.length).toBeLessThanOrEqual(10);
  });

  it("encontra por EAN só com match exato", async () => {
    const exact = await mockSearchProducts({ q: "7891234567895", limit: 8 });
    expect(exact.ok && exact.data.map((p) => p.ean)).toEqual(["7891234567895"]);

    const partial = await mockSearchProducts({ q: "789123", limit: 8 });
    expect(partial.ok && partial.data).toEqual([]);
  });

  it("ranqueia prefixo antes de contém, sem acento/caixa, desempate por nome", async () => {
    const res = await mockSearchProducts({ q: "AZITRO", limit: 8 });
    expect(res.ok && res.data[0]?.name).toBe("Azitromicina 500mg");

    // "mg" não é prefixo de nenhum nome, então tudo cai em "contém", ordenado por nome.
    const contains = await mockSearchProducts({ q: "500mg", limit: 50 });
    expect(contains.ok).toBe(true);
    if (contains.ok) {
      const names = contains.data.map((p) => p.name);
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "pt-BR")));
    }

    // "losartana" é prefixo do nome; "potassica" (sem acento) é só "contém".
    const prefixFirst = await mockSearchProducts({ q: "potassica", limit: 8 });
    expect(prefixFirst.ok && prefixFirst.data[0]?.name).toBe("Losartana Potássica 50mg");
  });

  it("respeita o limit", async () => {
    const res = await mockSearchProducts({ q: "m", limit: 2 });
    expect(res.ok && res.data.length).toBe(2);
  });
});

describe("dados de mock", () => {
  it("todos os produtos têm EAN com dígito verificador válido", () => {
    for (const p of MOCK_PRODUCTS) {
      if (p.ean) expect(isValidEan(p.ean), p.ean).toBe(true);
    }
  });

  it("a vitrine tem lotes suficientes para paginar com o pageSize mínimo do contrato", () => {
    const min = pageQuerySchema.parse({ pageSize: 10 }).pageSize;
    expect(buildMockLots("2026-12-01").length).toBeGreaterThan(min);
    expect(() => listLotsInput.parse({ page: 1, pageSize: 5 })).toThrow();
  });
});
