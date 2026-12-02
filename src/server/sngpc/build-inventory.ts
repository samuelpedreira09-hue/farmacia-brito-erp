import type { BuiltSngpc, InventoryRow, SngpcSettings } from "./types";
import { block, checkIssues, documentXml, isSngpcProduct, itemContent, tag, therapeuticClass, validateHeader, validateItem } from "./xml";

export function buildInventory(rows: readonly InventoryRow[], settings: SngpcSettings, date: string): BuiltSngpc {
  const issues = validateHeader(settings);
  const lots = rows.filter((row) => isSngpcProduct(row) && row.balance !== 0);
  for (const lot of lots) validateItem(lot, lot.balance, issues);
  checkIssues(issues);

  const items = lots.map((lot) => block("entradaMedicamentos",
    block("medicamentoEntrada", therapeuticClass(lot) + itemContent(lot, lot.balance)),
  ));
  const xml = documentXml("mensagemSNGPCInventario", settings, tag("data", date), items.join(""));
  return { xml, count: lots.length, warnings: [] };
}
