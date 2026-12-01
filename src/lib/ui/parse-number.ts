/**
 * Parsers de campos numéricos digitados em pt-BR. Nunca "adivinham": formato fora da lista → inválido.
 * Retorno: { ok: true, value } (value undefined = campo vazio) | { ok: false, message }.
 */
export type ParseResult = { ok: true; value: number | undefined } | { ok: false; message: string };

export const MONEY_FORMAT_MESSAGE = "Valor inválido. Use 12,50 ou 1.234,56";
export const INTEGER_FORMAT_MESSAGE = "Informe um número inteiro (ex.: 10 ou 1.500)";

const clean = (raw: string) => raw.trim().replace(/^R\$\s*/i, "");

/**
 * Aceita: 12 | 12,5 | 12,50 | 1.234 | 1.234,56 | 12.50 (ponto decimal com 1–2 casas, ex.: colado).
 * Recusa: agrupamento errado (1.23,45), vírgula e ponto trocados (1,234.56), mais de 2 casas, sinal.
 * "1.234" é milhar (BRL); "12.50" é decimal porque o grupo depois do ponto não tem 3 dígitos.
 */
export function parseMoneyBR(raw: string | number | null | undefined): ParseResult {
  if (raw === null || raw === undefined) return { ok: true, value: undefined };
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 ? { ok: true, value: raw } : { ok: false, message: MONEY_FORMAT_MESSAGE };
  const s = clean(raw);
  if (s === "") return { ok: true, value: undefined };
  if (/^\d+$/.test(s)) return { ok: true, value: Number(s) };
  if (/^\d+,\d{1,2}$/.test(s)) return { ok: true, value: Number(s.replace(",", ".")) };
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) return { ok: true, value: Number(s.replace(/\./g, "").replace(",", ".")) };
  if (/^\d+\.\d{1,2}$/.test(s)) return { ok: true, value: Number(s) };
  return { ok: false, message: MONEY_FORMAT_MESSAGE };
}

/** Aceita: 10 | 1500 | 1.500 (milhar). Recusa: 1.5, 1,5, 10,0, sinal, letras. */
export function parseIntegerBR(raw: string | number | null | undefined): ParseResult {
  if (raw === null || raw === undefined) return { ok: true, value: undefined };
  if (typeof raw === "number") return Number.isInteger(raw) && raw >= 0 ? { ok: true, value: raw } : { ok: false, message: INTEGER_FORMAT_MESSAGE };
  const s = clean(raw);
  if (s === "") return { ok: true, value: undefined };
  if (/^\d+$/.test(s)) return { ok: true, value: Number(s) };
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return { ok: true, value: Number(s.replace(/\./g, "")) };
  return { ok: false, message: INTEGER_FORMAT_MESSAGE };
}

/** 12.5 → "12,50" (para preencher o campo na edição; sem separador de milhar). */
export function formatMoneyInput(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : value.toFixed(2).replace(".", ",");
}
