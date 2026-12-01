import { describe, expect, it } from "vitest";
import { createProductInput, updateProductInput } from "./api-f2";

const id = "00000000-0000-4000-8000-0000000000aa";

describe("updateProductInput (PATCH parcial)", () => {
  it("não inventa defaults: só o que veio no patch", () => {
    expect(updateProductInput.parse({ id, sale_price: 12 })).toEqual({ id, sale_price: 12 });
  });

  it("aceita só a lista, sem classification (o banco valida o estado final)", () => {
    expect(updateProductInput.parse({ id, controlled_list: "B1" })).toEqual({ id, controlled_list: "B1" });
  });

  it("deixar de ser controlado exige limpar a lista (null)", () => {
    expect(updateProductInput.safeParse({ id, classification: "free", controlled_list: null }).success).toBe(true);
    expect(updateProductInput.safeParse({ id, classification: "free", controlled_list: "B1" }).success).toBe(false);
    expect(updateProductInput.safeParse({ id, classification: "controlled" }).success).toBe(false);
  });

  it("venda acima do PMC é recusada quando os dois vêm", () => {
    expect(updateProductInput.safeParse({ id, sale_price: 30, pmc: 20 }).success).toBe(false);
  });
});

describe("createProductInput", () => {
  it("aplica defaults no cadastro", () => {
    const v = createProductInput.parse({ name: "Dipirona" });
    expect(v).toMatchObject({ classification: "free", min_stock: 0 });
  });
  it("controlado sem lista é recusado", () => {
    expect(createProductInput.safeParse({ name: "Clonazepam", classification: "controlled" }).success).toBe(false);
  });
});
