import { formatBRL, type AuditRow } from "@/lib/contracts";

/** Nome legível das tabelas auditadas (mesma lista de auditTableSchema). */
export const AUDIT_TABLE_LABEL: Record<string, string> = {
  profiles: "Usuários",
  settings: "Configurações",
  products: "Produtos",
  lots: "Lotes",
  stock_movements: "Movimentações",
  suppliers: "Fornecedores",
  nfe_imports: "Importações de NF-e",
  sales: "Vendas",
  prescriptions: "Receitas",
  dispensations: "Dispensações",
  dispensation_items: "Itens de dispensação",
  inventory_counts: "Inventários",
  inventory_count_items: "Itens de inventário",
};

export const AUDIT_ACTION_LABEL: Record<AuditRow["action"], string> = {
  INSERT: "Inclusão",
  UPDATE: "Alteração",
  DELETE: "Exclusão",
};

export const AUDIT_ACTION_STYLE: Record<AuditRow["action"], string> = {
  INSERT: "border-expiry-ok-border bg-expiry-ok-bg text-expiry-ok",
  UPDATE: "border-expiry-warning-border bg-expiry-warning-bg text-expiry-warning",
  DELETE: "border-expiry-expired-border bg-expiry-expired-bg text-expiry-expired",
};

const FIELD_LABEL: Record<string, string> = {
  full_name: "Nome",
  role: "Papel",
  active: "Ativo",
  email: "E-mail",
  crf_number: "CRF",
  crf_uf: "UF do CRF",
  sale_price: "Preço de venda",
  cost_price: "Custo",
  pmc: "PMC",
  min_stock: "Estoque mínimo",
  status: "Situação",
  quantity: "Quantidade",
  lot_number: "Lote",
  expires_on: "Validade",
  sngpc_transmitter_cpf: "CPF do transmissor",
  closed_at: "Fechado em",
  finalized_at: "Finalizado em",
  finalized_by: "Finalizado por",
};

/** "sale_price" → "Preço de venda"; sem tradução, vira "Sale price". */
export function auditFieldLabel(field: string): string {
  return FIELD_LABEL[field] ?? field.replaceAll("_", " ").replace(/^./, (char) => char.toUpperCase());
}

/** Valores do JSONB na tela: moeda para campos de dinheiro, Sim/Não para booleanos. */
export function formatAuditValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (typeof value === "number" && /(price|cost|pmc|value|total)/.test(field)) return formatBRL(value);
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** União das chaves de antes/depois, em ordem alfabética. */
export function auditFields(row: AuditRow): string[] {
  const keys = new Set([...Object.keys(row.old_data ?? {}), ...Object.keys(row.new_data ?? {})]);
  return [...keys].sort((a, b) => a.localeCompare(b, "pt-BR"));
}
