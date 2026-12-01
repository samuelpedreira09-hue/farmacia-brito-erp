/**
 * Formatação pt-BR padrão do sistema (BRL, dd/MM/yyyy, fuso America/Bahia).
 * Use sempre estas funções na UI e nos relatórios. Dono: Maestro.
 */
import { APP_TIMEZONE } from "./expiry";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const int = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const dateTime = new Intl.DateTimeFormat("pt-BR", {
  timeZone: APP_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** 1234.5 → "R$ 1.234,50" */
export const formatBRL = (value: number) => brl.format(value);

/** 1234 → "1.234" */
export const formatQuantity = (value: number) => int.format(value);

/** "2026-12-01" (coluna date) → "01/12/2026". Não aplica fuso: date não tem hora. */
export function formatDate(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

/** timestamptz ISO → "01/12/2026 14:05" no fuso da farmácia. */
export const formatDateTime = (iso: string | Date) => dateTime.format(typeof iso === "string" ? new Date(iso) : iso);

/** "01/12/2026" → "2026-12-01" (ou null se inválida). */
export function parseDateBR(value: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!m) return null;
  const [, d, mo, y] = m;
  const iso = `${y}-${mo}-${d}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  return dt.getUTCDate() === Number(d) && dt.getUTCMonth() + 1 === Number(mo) ? iso : null;
}
