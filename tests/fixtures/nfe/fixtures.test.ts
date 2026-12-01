import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "tests", "fixtures", "nfe");
const SEED_CATALOG = join(process.cwd(), "supabase", "seed", "10_catalog.sql");

const VALIDOS = ["nfe-basica.xml", "nfe-dois-lotes.xml", "nfe-sem-gtin.xml"] as const;

const ler = (arquivo: string): string => readFileSync(join(DIR, arquivo), "utf8");
const contar = (texto: string, trecho: string): number => texto.split(trecho).length - 1;

function chaveDeAcesso(xml: string): string {
  const match = /<infNFe\b[^>]*\bId="NFe(\d{44})"/.exec(xml);
  if (!match) throw new Error("infNFe sem Id de 44 dígitos");
  return match[1]!;
}

function extrair(xml: string, tag: string): string[] {
  return [...xml.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, "g"))].map((m) => m[1]!);
}

describe("fixtures de NF-e: estrutura", () => {
  it.each(VALIDOS)("%s é NF-e modelo 55 versão 4.00 com infNFe e itens", (arquivo) => {
    const xml = ler(arquivo);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<nfeProc versao="4.00">');
    expect(xml).toContain('<infNFe Id="NFe');
    expect(xml).toContain('versao="4.00"');
    expect(xml).toContain("<mod>55</mod>");
    expect(chaveDeAcesso(xml)).toMatch(/^\d{44}$/);
    expect(contar(xml, "<det ")).toBeGreaterThanOrEqual(1);
    expect(contar(xml, "<prod>")).toBe(contar(xml, "</prod>"));
    expect(xml).toContain("<emit>");
    expect(xml).toContain("<dest>");
    expect(xml).toContain("FARMACIA BRITO LTDA");
    expect(xml).toContain("<total>");
    expect(xml).toContain("<vNF>");
    expect(xml).toContain("<dhEmi>2026-11-28T10:00:00-03:00</dhEmi>");
    expect(contar(xml, '<imposto/>')).toBe(contar(xml, "<det "));
  });

  it("as 3 chaves de acesso são diferentes entre si", () => {
    const chaves = VALIDOS.map((arquivo) => chaveDeAcesso(ler(arquivo)));
    expect(new Set(chaves).size).toBe(3);
    for (const chave of chaves) expect(chave).toMatch(/^\d{44}$/);
  });

  it("nfe-invalida.xml é bem-formado, mas não tem infNFe", () => {
    const xml = ler("nfe-invalida.xml");
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain("<nfeProc");
    expect(xml).not.toContain("<infNFe");
    expect(xml).not.toContain("<det ");
    expect(xml).toContain("</nfeProc>");
  });
});

describe("fixtures de NF-e: nfe-basica.xml", () => {
  const xml = ler("nfe-basica.xml");
  const eans = extrair(xml, "cEAN");
  const registros = extrair(xml, "cProdANVISA");

  it("tem 3 itens, cada um com EAN e 1 rastro", () => {
    expect(contar(xml, "<det ")).toBe(3);
    expect(eans).toHaveLength(3);
    expect(new Set(eans).size).toBe(3);
    expect(contar(xml, "<rastro>")).toBe(3);
  });

  it("os EAN e registros ANVISA existem em supabase/seed/10_catalog.sql", () => {
    const catalogo = readFileSync(SEED_CATALOG, "utf8");
    for (const ean of eans) {
      expect(ean).toMatch(/^789\d{10}$/);
      expect(catalogo).toContain(`'${ean}'`);
    }
    expect(registros).toHaveLength(3);
    for (const registro of registros) {
      expect(registro).toMatch(/^\d{13}$/);
      expect(catalogo).toContain(`'${registro}'`);
    }
  });

  it("as validades estão no futuro (2027–2028)", () => {
    const validades = extrair(xml, "dVal");
    expect(validades).toHaveLength(3);
    for (const validade of validades) {
      expect(validade).toMatch(/^202[78]-\d{2}-\d{2}$/);
    }
  });
});

describe("fixtures de NF-e: nfe-dois-lotes.xml", () => {
  const xml = ler("nfe-dois-lotes.xml");

  it("tem 1 item com 2 rastros que somam a quantidade do item", () => {
    expect(contar(xml, "<det ")).toBe(1);
    expect(contar(xml, "<rastro>")).toBe(2);

    const lotes = extrair(xml, "qLote").map(Number);
    expect(lotes).toEqual([6, 4]);
    expect(lotes.reduce((a, b) => a + b, 0)).toBe(Number(extrair(xml, "qCom")[0]));
    expect(extrair(xml, "qCom")[0]).toBe("10.0000");
    expect(extrair(xml, "nLote")).toHaveLength(2);
  });
});

describe("fixtures de NF-e: nfe-sem-gtin.xml", () => {
  const xml = ler("nfe-sem-gtin.xml");

  it("tem 2 itens SEM GTIN e nenhum rastro", () => {
    expect(contar(xml, "<det ")).toBe(2);
    expect(contar(xml, "<cEAN>SEM GTIN</cEAN>")).toBe(2);
    expect(contar(xml, "<cEANTrib>SEM GTIN</cEANTrib>")).toBe(2);
    expect(contar(xml, "<rastro>")).toBe(0);
  });
});
