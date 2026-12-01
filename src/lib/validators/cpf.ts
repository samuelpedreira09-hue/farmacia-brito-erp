/**
 * CPF (Cadastro de Pessoas Físicas).
 * Funções puras, sem dependências. Aceitam valor com ou sem máscara.
 */
import { onlyDigits } from "./cnpj";

const FIRST_WEIGHTS = [10, 9, 8, 7, 6, 5, 4, 3, 2] as const;
const SECOND_WEIGHTS = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2] as const;

/** Dígito verificador módulo 11 (resto < 2 => 0, senão 11 - resto). */
function checkDigit(digits: string, weights: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < weights.length; i += 1) {
    sum += Number(digits[i]) * weights[i]!;
  }
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

/** Valida CPF: 11 dígitos, rejeita sequências repetidas e confere os 2 DVs. */
export function isValidCpf(v: string): boolean {
  const digits = onlyDigits(v);
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  const first = checkDigit(digits, FIRST_WEIGHTS);
  if (first !== Number(digits[9])) return false;

  const second = checkDigit(digits, SECOND_WEIGHTS);
  return second === Number(digits[10]);
}

/** Formata CPF progressivamente: "123.456.789-09". Descarta o excedente. */
export function formatCpf(v: string): string {
  const d = onlyDigits(v).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}
