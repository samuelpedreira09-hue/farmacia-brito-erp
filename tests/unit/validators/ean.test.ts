import { describe, expect, it } from "vitest";
import { ean13CheckDigit, isValidEan } from "@/lib/validators/ean";

describe("ean13CheckDigit", () => {
  it("calcula o dígito verificador de 12 dígitos", () => {
    expect(ean13CheckDigit("789123456789")).toBe(5);
    expect(ean13CheckDigit("123456789012")).toBe(8);
    expect(ean13CheckDigit("111111111111")).toBe(6);
    expect(ean13CheckDigit("789000000001")).toBe(7);
    expect(ean13CheckDigit("000000000000")).toBe(0);
    expect(ean13CheckDigit("999999999999")).toBe(4);
  });

  it("aceita valor com máscara", () => {
    expect(ean13CheckDigit("789.123.456.789")).toBe(5);
    expect(ean13CheckDigit("789 123 456 789")).toBe(5);
  });

  it("rejeita entrada que não tenha exatamente 12 dígitos", () => {
    expect(() => ean13CheckDigit("")).toThrow(RangeError);
    expect(() => ean13CheckDigit("78912345678")).toThrow(RangeError);
    expect(() => ean13CheckDigit("7891234567895")).toThrow(RangeError);
    expect(() => ean13CheckDigit("78912345678a")).toThrow(RangeError);
    expect(() => ean13CheckDigit("abc")).toThrow(RangeError);
  });
});

describe("isValidEan", () => {
  it("aceita GTIN-8, GTIN-12, EAN-13 e GTIN-14", () => {
    expect(isValidEan("7891234567895")).toBe(true);
    expect(isValidEan("12345670")).toBe(true);
    expect(isValidEan("123456789012")).toBe(true);
    expect(isValidEan("12345678901231")).toBe(true);
    expect(isValidEan("7890000000017")).toBe(true);
    expect(isValidEan("789.123.456.7895")).toBe(true);
  });

  it("rejeita DV errado", () => {
    expect(isValidEan("7891234567896")).toBe(false);
    expect(isValidEan("12345671")).toBe(false);
    expect(isValidEan("123456789013")).toBe(false);
    expect(isValidEan("12345678901232")).toBe(false);
    expect(isValidEan("7890000000018")).toBe(false);
  });

  it("rejeita tamanhos não suportados", () => {
    expect(isValidEan("")).toBe(false);
    expect(isValidEan("1234567")).toBe(false);
    expect(isValidEan("123456789")).toBe(false);
    expect(isValidEan("123456789012345")).toBe(false);
    expect(isValidEan("abc")).toBe(false);
  });

  it("rejeita sequências com todos os dígitos iguais", () => {
    expect(isValidEan("00000000")).toBe(false);
    expect(isValidEan("111111111111")).toBe(false);
    expect(isValidEan("9999999999999")).toBe(false);
  });
});
