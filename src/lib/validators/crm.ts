/**
 * CRM — registro profissional médico (número + UF).
 * Funções puras, sem dependências.
 */
import { onlyDigits } from "./cnpj";

/** As 27 unidades federativas do Brasil. */
export const UFS = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
] as const;

export type Uf = (typeof UFS)[number];

const UF_SET: ReadonlySet<string> = new Set(UFS);

/** Valida CRM: número com 4 a 7 dígitos e UF entre as 27 siglas. */
export function isValidCrm(numero: string, uf: string): boolean {
  const digits = onlyDigits(numero);
  if (digits.length < 4 || digits.length > 7) return false;
  return UF_SET.has(uf.trim().toUpperCase());
}
