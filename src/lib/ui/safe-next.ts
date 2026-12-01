const BASE = "http://x";

/** true = recusar: /login (qualquer forma) ou caminho que, decodificado, viraria "//host" ou teria "\\". */
function isUnsafePath(pathname: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return true; // escape inválido: trata como suspeito
  }
  if (decoded.startsWith("//") || decoded.includes("\\") || /[\u0000-\u001f\u007f]/.test(decoded)) return true;
  const trimmed = decoded.replace(/\/+$/, "").toLowerCase();
  return trimmed === "/login" || trimmed.startsWith("/login/");
}

/**
 * Destino pós-login vindo de ?next=. Só aceita caminho interno; qualquer outra coisa → "/".
 * 1. Recusas literais: precisa começar com "/", não com "//" nem "/\" (o navegador trata como "//"),
 *    e sem caractere de controle.
 * 2. Resolve com new URL(value, "http://x"): a origem precisa continuar "http://x" e o pathname já
 *    vem normalizado ("/./login" e "/estoque/../login" viram "/login").
 * 3. Recusa a própria /login (com ou sem barra final, query ou hash) para evitar laço, e caminho que
 *    decodificado vira "//host" (ex.: "/%2F%2Fevil.com").
 * Retorna pathname + search + hash normalizados.
 */
export function safeNext(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  if (value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return "/";

  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return "/";
  }
  if (url.origin !== BASE) return "/";
  if (!url.pathname.startsWith("/") || url.pathname.startsWith("//")) return "/";
  if (isUnsafePath(url.pathname)) return "/";
  return url.pathname + url.search + url.hash;
}
