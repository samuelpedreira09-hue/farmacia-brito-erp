import { describe, expect, it } from "vitest";
import { UFS, isValidCrm } from "@/lib/validators/crm";

describe("UFS", () => {
  it("lista as 27 unidades federativas, sem repetição", () => {
    expect(UFS).toHaveLength(27);
    expect(new Set(UFS).size).toBe(27);
    expect(UFS).toContain("BA");
    expect(UFS).toContain("SP");
    expect(UFS).toContain("DF");
  });
});

describe("isValidCrm", () => {
  it("aceita número de 4 a 7 dígitos com UF válida", () => {
    expect(isValidCrm("123456", "BA")).toBe(true);
    expect(isValidCrm("1234", "SP")).toBe(true);
    expect(isValidCrm("1234567", "RJ")).toBe(true);
    expect(isValidCrm("CRM-BA 123456", "ba")).toBe(true);
    expect(isValidCrm("123 456", " DF ")).toBe(true);
    expect(isValidCrm("99999", "MG")).toBe(true);
  });

  it("rejeita número fora de 4 a 7 dígitos", () => {
    expect(isValidCrm("12", "BA")).toBe(false);
    expect(isValidCrm("123", "BA")).toBe(false);
    expect(isValidCrm("12345678", "BA")).toBe(false);
    expect(isValidCrm("", "BA")).toBe(false);
    expect(isValidCrm("abc", "BA")).toBe(false);
  });

  it("rejeita UF inválida", () => {
    expect(isValidCrm("123456", "XX")).toBe(false);
    expect(isValidCrm("123456", "")).toBe(false);
    expect(isValidCrm("123456", "BR")).toBe(false);
    expect(isValidCrm("123456", "BAHIA")).toBe(false);
    expect(isValidCrm("123456", "1A")).toBe(false);
  });
});
