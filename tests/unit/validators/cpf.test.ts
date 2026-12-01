import { describe, expect, it } from "vitest";
import { formatCpf, isValidCpf } from "@/lib/validators/cpf";

describe("isValidCpf", () => {
  it("aceita CPF válido com e sem máscara", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("52998224725")).toBe(true);
    expect(isValidCpf("111.444.777-35")).toBe(true);
    expect(isValidCpf("12345678909")).toBe(true);
    expect(isValidCpf("987.654.321-00")).toBe(true);
    expect(isValidCpf("39053344705")).toBe(true);
    expect(isValidCpf("01234567890")).toBe(true);
    expect(isValidCpf(" 529.982.247-25 ")).toBe(true);
  });

  it("rejeita CPF com dígito verificador errado", () => {
    expect(isValidCpf("529.982.247-24")).toBe(false);
    expect(isValidCpf("52998224724")).toBe(false);
    expect(isValidCpf("11144477736")).toBe(false);
    expect(isValidCpf("12345678908")).toBe(false);
    expect(isValidCpf("39053344704")).toBe(false);
  });

  it("rejeita quantidade de dígitos diferente de 11", () => {
    expect(isValidCpf("")).toBe(false);
    expect(isValidCpf("5299822472")).toBe(false);
    expect(isValidCpf("529982247250")).toBe(false);
    expect(isValidCpf("123")).toBe(false);
    expect(isValidCpf("abc")).toBe(false);
  });

  it("rejeita sequências com todos os dígitos iguais", () => {
    expect(isValidCpf("00000000000")).toBe(false);
    expect(isValidCpf("11111111111")).toBe(false);
    expect(isValidCpf("999.999.999-99")).toBe(false);
  });
});

describe("formatCpf", () => {
  it("formata CPF completo", () => {
    expect(formatCpf("52998224725")).toBe("529.982.247-25");
    expect(formatCpf("529.982.247-25")).toBe("529.982.247-25");
    expect(formatCpf("12345678909")).toBe("123.456.789-09");
    expect(formatCpf(" 39053344705 ")).toBe("390.533.447-05");
  });

  it("formata parcialmente enquanto o usuário digita", () => {
    expect(formatCpf("")).toBe("");
    expect(formatCpf("5")).toBe("5");
    expect(formatCpf("5299")).toBe("529.9");
    expect(formatCpf("529982")).toBe("529.982");
    expect(formatCpf("5299822")).toBe("529.982.2");
    expect(formatCpf("5299822472")).toBe("529.982.247-2");
  });

  it("descarta o excedente e caracteres não numéricos", () => {
    expect(formatCpf("529982247259999")).toBe("529.982.247-25");
    expect(formatCpf("52a9b982c247d25")).toBe("529.982.247-25");
    expect(formatCpf("abc")).toBe("");
  });
});
