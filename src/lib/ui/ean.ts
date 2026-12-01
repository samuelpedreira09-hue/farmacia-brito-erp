/**
 * Validação de código de barras EAN/GTIN (8, 12, 13 ou 14 dígitos).
 * Pesos 3 e 1 da direita para a esquerda, excluindo o dígito verificador.
 */
export function isValidEanCode(raw: string): boolean {
  const digits = raw.replace(/\D/g, "");
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(digits)) {
    return false;
  }
  if (/^0+$/.test(digits)) {
    return false;
  }

  const body = digits.slice(0, -1);
  const checkDigit = Number(digits.slice(-1));
  let sum = 0;

  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[body.length - 1 - i]);
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }

  const expected = (10 - (sum % 10)) % 10;
  return checkDigit === expected;
}
