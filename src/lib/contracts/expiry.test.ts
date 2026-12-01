import { describe, expect, it } from "vitest";
import { daysUntil, expiryLabel, getExpiryStatus, isSellable, todayInAppTz } from "./expiry";

const T = "2026-12-01";

describe("faixas de validade", () => {
  it.each([
    ["2026-11-30", "expired"],
    ["2026-12-01", "critical"], // vence hoje
    ["2026-12-31", "critical"], // 30 dias
    ["2027-01-01", "warning"],  // 31 dias
    ["2027-03-01", "warning"],  // 90 dias
    ["2027-03-02", "ok"],       // 91 dias
  ])("%s → %s", (date, status) => {
    expect(getExpiryStatus(date, T)).toBe(status);
  });

  it("respeita limiares configuráveis", () => {
    expect(getExpiryStatus("2026-12-20", T, { criticalDays: 15, warningDays: 60 })).toBe("warning");
  });

  it("vencendo hoje é vendável; ontem não", () => {
    expect(isSellable("2026-12-01", T)).toBe(true);
    expect(isSellable("2026-11-30", T)).toBe(false);
  });

  it("textos em pt-BR", () => {
    expect(expiryLabel("2026-12-13", T)).toBe("vence em 12 dias");
    expect(expiryLabel("2026-12-01", T)).toBe("vence hoje");
    expect(expiryLabel("2026-12-02", T)).toBe("vence amanhã");
    expect(expiryLabel("2026-11-30", T)).toBe("vencido ontem");
    expect(expiryLabel("2026-11-28", T)).toBe("vencido há 3 dias");
  });

  it("hoje no fuso da Bahia (UTC-3), não UTC", () => {
    // 01/12 01:30 UTC = 30/11 22:30 em Salvador/Feira de Santana
    expect(todayInAppTz(new Date("2026-12-01T01:30:00Z"))).toBe("2026-11-30");
    expect(daysUntil("2027-12-01", T)).toBe(365);
  });
});
