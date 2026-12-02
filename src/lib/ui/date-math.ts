/** "2026-12-01" + 10 → "2026-12-11" (datas sem hora, em UTC para não sofrer com fuso). */
export function addDaysIsoUtc(iso: string, days: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}
