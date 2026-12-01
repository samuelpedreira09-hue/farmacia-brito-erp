import { describe, expect, it } from "vitest";
import { formatCnpj, isValidCnpj, onlyDigits } from "@/lib/validators/cnpj";

describe("onlyDigits", () => {
  it("mantém apenas os dígitos", () => {
    expect(onlyDigits("11.222.333/0001-81")).toBe("11222333000181");
    expect(onlyDigits("11222333000181")).toBe("11222333000181");
    expect(onlyDigits("11 222 333 0001 81")).toBe("11222333000181");
    expect(onlyDigits("(11) 222-333")).toBe("11222333");
    expect(onlyDigits("0000-0000")).toBe("00000000");
  });

  it("devolve string vazia quando não há dígitos", () => {
    expect(onlyDigits("")).toBe("");
    expect(onlyDigits("abc")).toBe("");
    expect(onlyDigits("./-")).toBe("");
    expect(onlyDigits("   ")).toBe("");
  });
});

describe("isValidCnpj", () => {
  it("aceita CNPJ válido com e sem máscara", () => {
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11222333000181")).toBe(true);
    expect(isValidCnpj("12.345.678/0001-95")).toBe(true);
    expect(isValidCnpj("98765432000198")).toBe(true);
    expect(isValidCnpj("45.678.912/0001-55")).toBe(true);
    expect(isValidCnpj("31415926000171")).toBe(true);
    expect(isValidCnpj(" 27.182.818/0001-29 ")).toBe(true);
  });

  it("rejeita CNPJ com dígito verificador errado", () => {
    expect(isValidCnpj("11.222.333/0001-80")).toBe(false);
    expect(isValidCnpj("11222333000180")).toBe(false);
    expect(isValidCnpj("12345678000196")).toBe(false);
    expect(isValidCnpj("98765432000197")).toBe(false);
    expect(isValidCnpj("31415926000170")).toBe(false);
  });

  it("rejeita quantidade de dígitos diferente de 14", () => {
    expect(isValidCnpj("")).toBe(false);
    expect(isValidCnpj("1122233300018")).toBe(false);
    expect(isValidCnpj("112223330001811")).toBe(false);
    expect(isValidCnpj("123")).toBe(false);
    expect(isValidCnpj("abc")).toBe(false);
  });

  it("rejeita sequências com todos os dígitos iguais", () => {
    expect(isValidCnpj("00000000000000")).toBe(false);
    expect(isValidCnpj("11111111111111")).toBe(false);
    expect(isValidCnpj("99.999.999/9999-99")).toBe(false);
  });
});

describe("formatCnpj", () => {
  it("formata CNPJ completo", () => {
    expect(formatCnpj("11222333000181")).toBe("11.222.333/0001-81");
    expect(formatCnpj("11.222.333/0001-81")).toBe("11.222.333/0001-81");
    expect(formatCnpj("12345678000195")).toBe("12.345.678/0001-95");
    expect(formatCnpj(" 31415926000171 ")).toBe("31.415.926/0001-71");
  });

  it("formata parcialmente enquanto o usuário digita", () => {
    expect(formatCnpj("")).toBe("");
    expect(formatCnpj("1")).toBe("1");
    expect(formatCnpj("112")).toBe("11.2");
    expect(formatCnpj("11222")).toBe("11.222");
    expect(formatCnpj("11222333")).toBe("11.222.333");
    expect(formatCnpj("112223330001")).toBe("11.222.333/0001");
  });

  it("descarta o excedente e caracteres não numéricos", () => {
    expect(formatCnpj("112223330001819999")).toBe("11.222.333/0001-81");
    expect(formatCnpj("11a22b233c300d018e1")).toBe("11.222.333/0001-81");
    expect(formatCnpj("abc")).toBe("");
  });
});
