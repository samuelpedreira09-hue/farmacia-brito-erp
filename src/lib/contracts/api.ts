/**
 * Contrato de server actions / route handlers (input → output).
 * T2 implementa em /src/server (actions em /src/server/actions/*.ts com "use server").
 * T3 consome SOMENTE estes tipos; enquanto T2 não entrega, usa mocks que respeitam estes schemas.
 * Toda action retorna ActionResult<Output>. Dono: Maestro.
 */
import { z } from "zod";
import { expiryStatusSchema, lossReasonCodeSchema, movementTypeSchema, productClassSchema } from "./enums";
import type { LotBalance, Product, ProductStock, StockMovement, Lot } from "./entities";
import { pageQuerySchema, type Page } from "./result";

const uuid = z.uuid();
const isoDate = z.iso.date();
const reason = z.string().trim().min(3, "Informe o motivo (mínimo 3 caracteres)").max(500);
const qty = z.number().int().positive("Quantidade deve ser maior que zero");

// =====================================================================
// F1 — Movimentações, saldo, FEFO, alertas (T2)
// =====================================================================

/**
 * stock.registerEntry — cria (ou reaproveita) o lote e lança movimento 'entry' numa transação: `rpc('register_entry')`.
 * Papéis: admin, pharmacist, stock_keeper. lot_number é normalizado (trim + maiúsculas).
 * Mesmo produto + lote com validade (ou fabricação informada) diferente → BUSINESS_RULE (P0001).
 */
export const registerEntryInput = z
  .object({
    product_id: uuid,
    lot_number: z.string().trim().min(1, "Informe o lote").max(40),
    manufactured_on: isoDate.optional(),
    expires_on: isoDate,
    quantity: qty,
    unit_cost: z.number().nonnegative().optional(),
    supplier_id: uuid.optional(),
    invoice_number: z.string().trim().max(20).optional(),
    /** Data de emissão da NF (dd/mm/aaaa na UI). Necessária para o SNGPC em entrada de controlado/antimicrobiano. */
    invoice_date: isoDate.optional(),
    reason: reason.default("Entrada de mercadoria"),
  })
  .refine((v) => !v.manufactured_on || v.manufactured_on <= v.expires_on, {
    path: ["manufactured_on"],
    message: "Fabricação deve ser anterior à validade",
  });
export type RegisterEntryInput = z.infer<typeof registerEntryInput>;
export interface RegisterEntryOutput {
  lot: Lot;
  movement: StockMovement;
  lot_created: boolean; // false = lote já existia (mesmo produto + número): soma ao saldo
}

/** stock.planFefo — só calcula (não grava). Lotes vencidos e sem saldo ficam fora. Empate de validade: lote mais antigo (created_at) primeiro, depois lot_number. */
export const planFefoInput = z.object({ product_id: uuid, quantity: qty });
export type PlanFefoInput = z.infer<typeof planFefoInput>;
export interface FefoAllocation {
  lot_id: string;
  lot_number: string;
  expires_on: string;
  available: number;
  quantity: number;
}
export interface PlanFefoOutput {
  allocations: FefoAllocation[];
  allocated: number;
  shortfall: number; // > 0 = saldo vendável insuficiente
}

/** stock.consumeFefo — saída por FEFO (pode consumir vários lotes) em uma transação (register_movements). Falha inteira se shortfall > 0. */
export const consumeFefoInput = z.object({
  product_id: uuid,
  quantity: qty,
  type: z.enum(["sale", "loss"]),
  reason,
  /** Motivo oficial (SNGPC) — obrigatório em perda de controlado/antimicrobiano. */
  loss_reason_code: lossReasonCodeSchema.optional(),
  sale_id: uuid.optional(),
});
export type ConsumeFefoInput = z.infer<typeof consumeFefoInput>;
export interface ConsumeFefoOutput {
  movements: StockMovement[];
}

/** stock.registerLotMovement — ajuste/perda/vencimento/inventário em lote específico. Controlado/antimicrobiano: só RT. */
export const registerLotMovementInput = z.object({
  lot_id: uuid,
  type: z.enum(["adjustment", "loss", "expiry", "inventory"]),
  quantity: z.number().int().refine((q) => q !== 0, "Quantidade não pode ser zero"), // com sinal
  reason,
  /** Motivo oficial (SNGPC) — obrigatório em perda de controlado/antimicrobiano. */
  loss_reason_code: lossReasonCodeSchema.optional(),
});
export type RegisterLotMovementInput = z.infer<typeof registerLotMovementInput>;

/** stock.reverseMovement — estorno: novo movimento com quantidade oposta (o original nunca é alterado). */
export const reverseMovementInput = z.object({ movement_id: z.number().int().positive(), reason });
export type ReverseMovementInput = z.infer<typeof reverseMovementInput>;

/** stock.writeOffExpired — baixa por vencimento de todos os lotes vencidos com saldo (ou de um lote). */
export const writeOffExpiredInput = z.object({ lot_id: uuid.optional(), reason: reason.default("Baixa por vencimento") });
export type WriteOffExpiredInput = z.infer<typeof writeOffExpiredInput>;
export interface WriteOffExpiredOutput {
  movements: StockMovement[];
  skipped_rt_required: string[]; // lot_ids de controlados quando o usuário não é RT
}

/** stock.listLots — Lotes & Validade (paginação no servidor). */
export const listLotsInput = pageQuerySchema.extend({
  product_id: uuid.optional(),
  /** Busca exata de um lote (Drawer). Combine com only_with_balance: false para ver lote zerado. */
  lot_id: uuid.optional(),
  expiry_status: z.array(expiryStatusSchema).optional(),
  only_with_balance: z.boolean().default(true),
});
export type ListLotsInput = z.infer<typeof listLotsInput>;
export interface LotRow extends LotBalance {
  product_name: string;
  product_ean: string | null;
  classification: z.infer<typeof productClassSchema>;
  days_to_expiry: number;
  location: string | null;
}
export type ListLotsOutput = Page<LotRow>;

/** stock.listMovements — extrato (por produto ou lote). */
export const listMovementsInput = pageQuerySchema.extend({
  product_id: uuid.optional(),
  lot_id: uuid.optional(),
  types: z.array(movementTypeSchema).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
export type ListMovementsInput = z.infer<typeof listMovementsInput>;
export interface MovementRow extends StockMovement {
  lot_number: string;
  product_name: string;
  user_name: string;
}
export type ListMovementsOutput = Page<MovementRow>;

/**
 * alerts.list — validade e estoque mínimo (ADR-009).
 * - out_of_stock: produto ATIVO, min_stock > 0, saldo vendável = 0 (vendável = lotes não vencidos).
 * - below_min: produto ATIVO, 0 < saldo vendável < min_stock. Exclusivo com out_of_stock (nunca os dois).
 * - expired_with_stock / expiry_critical / expiry_warning: por LOTE com saldo > 0, de qualquer produto
 *   (inclusive inativo: o estoque físico existe e precisa de ação).
 * - Um produto só com lotes vencidos gera out_of_stock (se min_stock > 0) + expired_with_stock por lote.
 */
export const alertKindSchema = z.enum(["expired_with_stock", "expiry_critical", "expiry_warning", "below_min", "out_of_stock"]);
export type AlertKind = z.infer<typeof alertKindSchema>;
export const listAlertsInput = z.object({ kinds: z.array(alertKindSchema).optional(), limit: z.number().int().max(500).default(100) });
export type ListAlertsInput = z.infer<typeof listAlertsInput>;
export interface Alert {
  kind: AlertKind;
  product_id: string;
  product_name: string;
  lot_id: string | null;
  lot_number: string | null;
  expires_on: string | null;
  days_to_expiry: number | null;
  balance: number;
  min_stock: number;
  severity: "high" | "medium" | "low";
}
export type ListAlertsOutput = Alert[];

// =====================================================================
// Catálogo e busca (Ctrl+K) — T2 entrega na F1 a busca; CRUD na F2
// =====================================================================

/** products.search — nome comercial, princípio ativo ou EAN (EAN exato tem prioridade). */
export const searchProductsInput = z.object({ q: z.string().trim().min(1).max(100), limit: z.number().int().max(50).default(10) });
export type SearchProductsInput = z.infer<typeof searchProductsInput>;
export interface ProductSearchHit {
  id: string;
  ean: string | null;
  name: string;
  active_ingredient: string | null;
  presentation: string | null;
  classification: z.infer<typeof productClassSchema>;
  sellable_balance: number;
  sale_price: number;
}
export type SearchProductsOutput = ProductSearchHit[];

/** products.getByEan — leitor de código de barras. */
export const getByEanInput = z.object({ ean: z.string().regex(/^[0-9]{8,14}$/, "Código de barras inválido") });
export type GetByEanOutput = (Product & { stock: ProductStock }) | null;

// =====================================================================
// Dashboard (F2) — definido já para o T3 montar com mock
// =====================================================================
export interface DashboardSummary {
  stock_value: number;          // soma saldo × custo (BRL)
  expiring_30: number;          // nº de lotes com saldo vencendo em 0..30 dias
  expiring_60: number;
  expiring_90: number;
  losses_month_value: number;   // perdas + vencimentos do mês (BRL)
  stockouts: number;            // produtos ativos com saldo vendável 0 e min_stock > 0
  expiry_timeline: { week_start: string; lots: number; units: number; value: number }[]; // próximas 12 semanas
  action_today: {
    expired_to_remove: number;
    below_min: number;
    controlled_pending: number; // dispensações pendentes de RT
  };
  top_idle: { product_id: string; product_name: string; days_without_sale: number; balance: number; value: number }[];
}

/**
 * Registro canônico das actions (nome → arquivo). T2 implementa exatamente estes nomes.
 * Arquivo: /src/server/actions/<grupo>.ts, export async function <nome>(input): Promise<ActionResult<Output>>
 */
export const ACTIONS = {
  "stock.registerEntry": "src/server/actions/stock.ts#registerEntry",
  "stock.planFefo": "src/server/actions/stock.ts#planFefo",
  "stock.consumeFefo": "src/server/actions/stock.ts#consumeFefo",
  "stock.registerLotMovement": "src/server/actions/stock.ts#registerLotMovement",
  "stock.reverseMovement": "src/server/actions/stock.ts#reverseMovement",
  "stock.writeOffExpired": "src/server/actions/stock.ts#writeOffExpired",
  "stock.listLots": "src/server/actions/stock.ts#listLots",
  "stock.listMovements": "src/server/actions/stock.ts#listMovements",
  "alerts.list": "src/server/actions/alerts.ts#listAlerts",
  "products.search": "src/server/actions/products.ts#searchProducts",
  "products.getByEan": "src/server/actions/products.ts#getByEan",
  "dashboard.getSummary": "src/server/actions/dashboard.ts#getDashboardSummary", // F2
} as const;
