/**
 * Regra de faixa de validade — mesma lógica de public.expiry_status() no banco.
 * VENCIDO < 0 dias | CRÍTICO 0..critical | ATENÇÃO critical+1..warning | OK > warning
 * "Vencendo hoje" = 0 dias = CRÍTICO (ainda vendável). Vencido = bloqueado para venda.
 * Dono: Maestro.
 */
import type { ExpiryStatus } from "./enums";

export const APP_TIMEZONE = "America/Bahia";

export interface ExpiryThresholds {
  criticalDays: number;
  warningDays: number;
}

export const DEFAULT_EXPIRY_THRESHOLDS: ExpiryThresholds = { criticalDays: 30, warningDays: 90 };

/** Data de hoje (yyyy-MM-dd) no fuso da farmácia. */
export function todayInAppTz(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Dias inteiros de `today` até `expiresOn` (ambos yyyy-MM-dd). Negativo = vencido. */
export function daysUntil(expiresOn: string, today: string = todayInAppTz()): number {
  const toUtc = (d: string) => {
    const [y, m, day] = d.split("-").map(Number);
    return Date.UTC(y!, m! - 1, day!);
  };
  return Math.round((toUtc(expiresOn) - toUtc(today)) / 86_400_000);
}

export function getExpiryStatus(
  expiresOn: string,
  today: string = todayInAppTz(),
  thresholds: ExpiryThresholds = DEFAULT_EXPIRY_THRESHOLDS,
): ExpiryStatus {
  const days = daysUntil(expiresOn, today);
  if (days < 0) return "expired";
  if (days <= thresholds.criticalDays) return "critical";
  if (days <= thresholds.warningDays) return "warning";
  return "ok";
}

/** Texto padrão para a UI: "vencido há 3 dias", "vence hoje", "vence amanhã", "vence em 12 dias". */
export function expiryLabel(expiresOn: string, today: string = todayInAppTz()): string {
  const days = daysUntil(expiresOn, today);
  if (days < -1) return `vencido há ${-days} dias`;
  if (days === -1) return "vencido ontem";
  if (days === 0) return "vence hoje";
  if (days === 1) return "vence amanhã";
  return `vence em ${days} dias`;
}

export const isSellable = (expiresOn: string, today: string = todayInAppTz()) => daysUntil(expiresOn, today) >= 0;
