/**
 * CNPJ (Cadastro Nacional da Pessoa Jurídica).
 * Funções puras, sem dependências. Aceitam valor com ou sem máscara.
 */

/** Remove tudo que não for dígito. */
export function onlyDigits(v: string): string {
  return v.replace(/\D/g, "");
}

const FIRST_WEIGHTS = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;
const SECOND_WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;

/** Dígito verificador módulo 11 (resto < 2 => 0, senão 11 - resto). */
function checkDigit(digits: string, weights: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < weights.length; i += 1) {
    sum += Number(digits[i]) * weights[i]!;
  }
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

/** Valida CNPJ: 14 dígitos, rejeita sequências repetidas e confere os 2 DVs. */
export function isValidCnpj(v: string): boolean {
  const digits = onlyDigits(v);
  if (digits.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(digits)) return false;

  const first = checkDigit(digits, FIRST_WEIGHTS);
  if (first !== Number(digits[12])) return false;

  const second = checkDigit(digits, SECOND_WEIGHTS);
  return second === Number(digits[13]);
}

/** Formata CNPJ progressivamente: "12.345.678/0001-95". Descarta o excedente. */
export function formatCnpj(v: string): string {
  const d = onlyDigits(v).slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}
