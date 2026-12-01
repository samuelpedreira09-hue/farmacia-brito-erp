/**
 * Destino pós-login vindo de ?next=. Só aceita caminho interno: começa com "/" e não com "//"
 * (nem "/\", que o navegador trata como "//"). Qualquer outra coisa → "/".
 * /login também volta para "/" (evita laço).
 */
export function safeNext(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\u007f]/.test(value)) return "/";
  if (value === "/login" || value.startsWith("/login?") || value.startsWith("/login/")) return "/";
  return value;
}
