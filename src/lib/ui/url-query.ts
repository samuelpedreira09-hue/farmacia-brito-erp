/** ?q= da URL → busca válida no contrato (pageQuerySchema: trim, máx. 100). */
export function qFromParam(value: string | null): string | undefined {
  return value?.trim().slice(0, 100) || undefined;
}
