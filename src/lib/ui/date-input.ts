import { parseDateBR } from "@/lib/contracts";

export const DATE_FORMAT_MESSAGE = "Data inválida. Use dd/mm/aaaa";

/** Máscara leve enquanto digita: "01122026" → "01/12/2026" (só dígitos, máx. 8). */
export function maskDateBR(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/** "01/12/2026" → { ok, value: "2026-12-01" }; vazio → value undefined; inválida → mensagem pt-BR. */
export function parseDateField(raw: string | undefined): { ok: true; value: string | undefined } | { ok: false; message: string } {
  const s = (raw ?? "").trim();
  if (s === "") return { ok: true, value: undefined };
  const iso = parseDateBR(s);
  return iso ? { ok: true, value: iso } : { ok: false, message: DATE_FORMAT_MESSAGE };
}

/** "2026-12-01" → "01/12/2026" para preencher campo. */
export function isoToBR(iso: string | null | undefined): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}
