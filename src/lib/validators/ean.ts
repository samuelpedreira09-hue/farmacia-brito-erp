/**
 * EAN/GTIN — código de barras comercial.
 * Aceita GTIN-8, GTIN-12 (UPC-A), GTIN-13 (EAN-13) e GTIN-14.
 * Funções puras, sem dependências. Aceitam valor com ou sem máscara.
 */
import { onlyDigits } from "./cnpj";

const GTIN_LENGTHS = [8, 12, 13, 14] as const;

/** Dígito verificador GTIN: pesos 3 e 1 da direita para a esquerda, excluindo o DV. */
function gtinCheckDigit(body: string): number {
  let sum = 0;
  let weight = 3;
  for (let i = body.length - 1; i >= 0; i -= 1) {
    sum += Number(body[i]) * weight;
    weight = 4 - weight;
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Dígito verificador de um EAN-13 a partir dos 12 primeiros dígitos.
 * @throws RangeError quando a entrada não tem exatamente 12 dígitos.
 */
export function ean13CheckDigit(first12: string): number {
  const digits = onlyDigits(first12);
  if (digits.length !== 12) {
    throw new RangeError("ean13CheckDigit espera 12 dígitos.");
  }
  return gtinCheckDigit(digits);
}

/** Valida EAN/GTIN de 8, 12, 13 ou 14 dígitos conferindo o DV. */
export function isValidEan(v: string): boolean {
  const digits = onlyDigits(v);
  if (!(GTIN_LENGTHS as readonly number[]).includes(digits.length)) return false;
  if (/^(\d)\1+$/.test(digits)) return false;
  return gtinCheckDigit(digits.slice(0, -1)) === Number(digits[digits.length - 1]);
}
