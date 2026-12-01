import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseNfe } from "@/server/nfe/parse";

export const fixture = (name: string) => readFileSync(new URL(`../fixtures/nfe/${name}.xml`, import.meta.url), "utf8");

describe("Parser NF-e 4.00", () => {
  it("lê o cabeçalho, o emitente e os itens", () => {
    const result = parseNfe(fixture("nfe-basica"));
    expect(result.header).toMatchObject({
      access_key: expect.stringMatching(/^\d{44}$/),
      issued_at: "2026-11-28T10:00:00-03:00",
      supplier_cnpj: "10000000000064",
      parsed: { emit: {
        legal_name: "DISTRIBUIDORA NORDESTE FARMA LTDA", phone: "7532000000",
        address: { cidade: "FEIRA DE SANTANA", uf: "BA", cep: "44025000" },
      } },
    });
    expect(result.items).toHaveLength(3);
    expect(result.items.every((item) => item.ean && item.lot_number && item.expires_on)).toBe(true);
  });

  it("separa rastros com suas quantidades e mantém o nItem original", () => {
    const result = parseNfe(fixture("nfe-dois-lotes"));
    expect(result.header.parsed.original_item_numbers).toEqual(["1", "1"]);
    expect(result.header.parsed.items).toEqual([{ nItem: "1", uCom: "UN", uTrib: "UN", qTrib: "10.0000" }]);
    expect(result.items).toMatchObject([
      { item_number: 1, quantity: 6, lot_number: "LOTE-TYL-L1", unit_cost: 10.9, anvisa_registry: "1100000000001" },
      { item_number: 2, quantity: 4, lot_number: "LOTE-TYL-L2", unit_cost: 10.9, expires_on: "2028-02-01" },
    ]);
  });

  it("deixa GTIN, lote e validade ausentes para a conferência", () => {
    const result = parseNfe(fixture("nfe-sem-gtin"));
    expect(result.items).toHaveLength(2);
    for (const item of result.items) expect(item).toMatchObject({ ean: null, lot_number: null, expires_on: null });
  });

  it.each(["nfe-invalida"])("rejeita %s", (name) => {
    expect(() => parseNfe(fixture(name))).toThrow("Arquivo não é uma NF-e válida");
  });

  it("rejeita XML malformado e entidades declaradas pelo documento", () => {
    expect(() => parseNfe("<NFe><infNFe></NFe>")).toThrow("Arquivo não é uma NF-e válida");
    expect(() => parseNfe('<!DOCTYPE nfeProc [<!ENTITY x "valor">]>' + fixture("nfe-basica")))
      .toThrow("Arquivo não é uma NF-e válida");
  });

  it("rejeita quando a soma dos rastros difere da quantidade comercial", () => {
    const xml = fixture("nfe-dois-lotes").replace("<qLote>4.0000</qLote>", "<qLote>3.0000</qLote>");
    expect(() => parseNfe(xml)).toThrow("Item 1: a soma dos lotes (9) difere da quantidade da nota (10)");
  });

  it.each([
    ["<qCom>10.0000</qCom>", "<qCom>10.5</qCom>", "Item 1: quantidade fracionada (10.5) não é suportada; confira a unidade"],
    ["<dVal>2027-12-01</dVal>", "", "Item 1: informe uma validade válida no lote"],
    ["<vUnCom>10.9000000000</vUnCom>", "<vUnCom>inválido</vUnCom>", "Item 1: valor unitário inválido"],
  ])("identifica a falha de validação no item da NF-e", (original, replacement, message) => {
    const xml = fixture("nfe-dois-lotes").replace(original, replacement);
    expect(() => parseNfe(xml)).toThrow(message);
  });
  it.each([
    [" un ", "120.0000", 12],
    ["CX", "120.0000", 1],
    ["UN", "115.0000", 1],
    ["UN", "120.00000000000000001", 1],
  ])("sugere o fator para unidade %s e quantidade tributável %s", (unit, quantity, factor) => {
    const xml = fixture("nfe-dois-lotes").replace("<uTrib>UN</uTrib>", `<uTrib>${unit}</uTrib>`)
      .replace("<qTrib>10.0000</qTrib>", `<qTrib>${quantity}</qTrib>`);
    expect(parseNfe(xml).items.map(({ units_per_package, quantity, unit_cost }) =>
      [units_per_package, quantity, unit_cost])).toEqual([[factor, 6, 10.9], [factor, 4, 10.9]]);
  });

  it("rejeita fator que excede o limite da conferência", () => {
    const xml = fixture("nfe-dois-lotes").replace("<qTrib>10.0000</qTrib>", "<qTrib>100010.0000</qTrib>");
    expect(() => parseNfe(xml)).toThrow("Item 1: o fator de embalagem (10001) supera o limite de 10.000");
  });
});
