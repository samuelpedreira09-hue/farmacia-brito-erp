/**
 * Banco em memória para os mocks da UI (F2). Mantém produtos, lotes e movimentações coerentes:
 * saldo do lote = soma das movimentações (nunca editado direto), igual ao banco real.
 * Só para desenvolvimento/vitrine/testes — nunca usado quando a action real existe.
 */
import {
  todayInAppTz,
  type ControlledList,
  type Lot,
  type MovementType,
  type Product,
  type ProductClass,
  type StockMovement,
} from "@/lib/contracts";
import { MOCK_PRODUCTS } from "./products";

export const MOCK_USERS = {
  admin: { id: "00000000-0000-4000-8000-000000000001", name: "Ana Gerente" },
  pharmacist: { id: "00000000-0000-4000-8000-000000000002", name: "Dr. Paulo RT" },
  stock_keeper: { id: "00000000-0000-4000-8000-000000000004", name: "Joana Estoquista" },
} as const;

export const MOCK_MANUFACTURERS = [
  { id: "30000000-0000-4000-8000-000000000001", name: "EMS" },
  { id: "30000000-0000-4000-8000-000000000002", name: "Eurofarma" },
  { id: "30000000-0000-4000-8000-000000000003", name: "Roche" },
  { id: "30000000-0000-4000-8000-000000000004", name: "Novo Nordisk" },
  { id: "30000000-0000-4000-8000-000000000005", name: "Medley" },
  { id: "30000000-0000-4000-8000-000000000006", name: "Neo Química" },
] as const;

export const MOCK_SUPPLIERS = [
  { id: "40000000-0000-4000-8000-000000000001", name: "Distribuidora Feira Med Ltda" },
  { id: "40000000-0000-4000-8000-000000000002", name: "Bahia Farma Distribuição S.A." },
] as const;

const CREATED_AT = "2026-10-01T12:00:00-03:00";

interface ProductExtra {
  manufacturer: number;
  ncm: string;
  anvisa: string;
  cost: number;
  pmc: number;
  min: number;
  aisle: string;
  shelf: string;
  list?: ControlledList;
}

/** Complementa os 8 produtos da busca (MOCK_PRODUCTS) com os campos do cadastro. */
const EXTRAS: ProductExtra[] = [
  { manufacturer: 1, ncm: "30049099", anvisa: "1023501230011", cost: 3.1, pmc: 9.9, min: 20, aisle: "G01", shelf: "P2" },
  { manufacturer: 2, ncm: "30041019", anvisa: "1004307210021", cost: 12.4, pmc: 34.5, min: 10, aisle: "G03", shelf: "P1" },
  { manufacturer: 3, ncm: "30049069", anvisa: "1010001230033", cost: 18.2, pmc: 42.9, min: 5, aisle: "CF", shelf: "B1", list: "B1" },
  { manufacturer: 4, ncm: "30043929", anvisa: "1176601230044", cost: 690, pmc: 1099.9, min: 2, aisle: "GEL", shelf: "01" },
  { manufacturer: 5, ncm: "30049099", anvisa: "1058300120055", cost: 6.3, pmc: 23.9, min: 15, aisle: "G02", shelf: "P4" },
  { manufacturer: 6, ncm: "30042099", anvisa: "1781701230066", cost: 9.8, pmc: 29.9, min: 10, aisle: "G03", shelf: "P2" },
  { manufacturer: 1, ncm: "30049099", anvisa: "1023501230077", cost: 4.2, pmc: 21.9, min: 12, aisle: "G05", shelf: "P1" },
  { manufacturer: 3, ncm: "30049069", anvisa: "1010001230088", cost: 15.3, pmc: 49.9, min: 4, aisle: "CF", shelf: "B1", list: "B1" },
];

interface LotSpec {
  id: string;
  product: number;
  lot: string;
  delta: number;
  qty: number;
  cost: number;
  /** saídas já ocorridas (vendas) para o saldo não ser só a entrada */
  sold?: number;
}

const LOT_SPECS: LotSpec[] = [
  { id: "20000000-0000-4000-8000-000000000001", product: 0, lot: "LOT-2401A", delta: -4, qty: 20, cost: 3.1, sold: 8 },
  { id: "20000000-0000-4000-8000-000000000002", product: 1, lot: "AMX-2508", delta: 0, qty: 12, cost: 12.4, sold: 4 },
  { id: "20000000-0000-4000-8000-000000000003", product: 2, lot: "RIV-9910", delta: 14, qty: 19, cost: 18.2 },
  { id: "20000000-0000-4000-8000-000000000004", product: 3, lot: "OZM-4402", delta: 45, qty: 6, cost: 690 },
  { id: "20000000-0000-4000-8000-000000000005", product: 4, lot: "LOS-1120", delta: 180, qty: 90, cost: 6.3, sold: 6 },
  { id: "20000000-0000-4000-8000-000000000006", product: 5, lot: "AZI-7781", delta: 24, qty: 27, cost: 9.8 },
  { id: "20000000-0000-4000-8000-000000000007", product: 6, lot: "OME-3319", delta: 72, qty: 70, cost: 4.2, sold: 6 },
  { id: "20000000-0000-4000-8000-000000000008", product: 7, lot: "FRT-8812", delta: 290, qty: 3, cost: 15.3 },
  { id: "20000000-0000-4000-8000-000000000009", product: 0, lot: "LOT-2507C", delta: 410, qty: 96, cost: 3.05 },
  { id: "20000000-0000-4000-8000-000000000010", product: 1, lot: "AMX-2611", delta: 118, qty: 30, cost: 12.1 },
  { id: "20000000-0000-4000-8000-000000000011", product: 6, lot: "OME-4120", delta: 7, qty: 18, cost: 4.2 },
  { id: "20000000-0000-4000-8000-000000000012", product: 4, lot: "LOS-0904", delta: -12, qty: 5, cost: 6.1 },
  { id: "20000000-0000-4000-8000-000000000013", product: 2, lot: "RIV-8801", delta: -2, qty: 4, cost: 18.2 },
];

export function addDaysIso(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + deltaDays)).toISOString().slice(0, 10);
}

export interface MockDb {
  today: string;
  products: Product[];
  lots: Lot[];
  movements: StockMovement[];
  nextMovementId: number;
}

function buildProducts(): Product[] {
  return MOCK_PRODUCTS.map((hit, i) => {
    const extra = EXTRAS[i]!;
    return {
      id: hit.id,
      ean: hit.ean,
      name: hit.name,
      active_ingredient: hit.active_ingredient,
      manufacturer_id: MOCK_MANUFACTURERS[extra.manufacturer - 1]!.id,
      presentation: hit.presentation,
      anvisa_registry: extra.anvisa,
      ncm: extra.ncm,
      classification: hit.classification as ProductClass,
      controlled_list: extra.list ?? null,
      cost_price: extra.cost,
      sale_price: hit.sale_price,
      pmc: extra.pmc,
      min_stock: extra.min,
      location_aisle: extra.aisle,
      location_shelf: extra.shelf,
      active: true,
      created_at: CREATED_AT,
      updated_at: CREATED_AT,
    };
  });
}

export function createMockDb(today: string = todayInAppTz()): MockDb {
  const products = buildProducts();
  const lots: Lot[] = [];
  const movements: StockMovement[] = [];
  let nextMovementId = 1;
  const push = (lot: Lot, type: MovementType, quantity: number, reason: string, at: string, user: string) => {
    movements.push({
      id: nextMovementId++,
      lot_id: lot.id,
      product_id: lot.product_id,
      type,
      quantity,
      reason,
      user_id: user,
      occurred_at: at,
      sale_id: null,
      dispensation_id: null,
      nfe_import_id: null,
      inventory_count_id: null,
      transfer_group: null,
      reverses_movement_id: null,
    });
  };

  for (const spec of LOT_SPECS) {
    const product = products[spec.product]!;
    const lot: Lot = {
      id: spec.id,
      product_id: product.id,
      lot_number: spec.lot,
      manufactured_on: addDaysIso(today, spec.delta - 720),
      expires_on: addDaysIso(today, spec.delta),
      supplier_id: MOCK_SUPPLIERS[spec.product % 2]!.id,
      nfe_import_id: null,
      invoice_number: `00${4100 + spec.product}`,
      unit_cost: spec.cost,
      created_by: MOCK_USERS.stock_keeper.id,
      created_at: CREATED_AT,
    };
    lots.push(lot);
    push(lot, "entry", spec.qty, "Entrada de mercadoria", `${addDaysIso(today, -60)}T09:00:00-03:00`, MOCK_USERS.stock_keeper.id);
    if (spec.sold) {
      push(lot, "sale", -spec.sold, "Venda no balcão", `${addDaysIso(today, -10)}T15:30:00-03:00`, MOCK_USERS.admin.id);
    }
  }

  // Perda do mês para o KPI "perdas do mês".
  const amx = lots[1]!;
  push(amx, "loss", -1, "Embalagem avariada", `${today.slice(0, 8)}01T10:00:00-03:00`, MOCK_USERS.stock_keeper.id);

  return { today, products, lots, movements, nextMovementId };
}

let current: MockDb | null = null;

/** Banco mock compartilhado pela sessão do navegador (recriado em resetMockDb). */
export function getMockDb(): MockDb {
  current ??= createMockDb();
  return current;
}

export function resetMockDb(today?: string): MockDb {
  current = createMockDb(today);
  return current;
}

export function lotBalance(db: MockDb, lotId: string): number {
  let sum = 0;
  for (const mv of db.movements) if (mv.lot_id === lotId) sum += mv.quantity;
  return sum;
}

export function userName(userId: string): string {
  return Object.values(MOCK_USERS).find((u) => u.id === userId)?.name ?? "Usuário";
}

export function manufacturerName(id: string | null): string | null {
  return MOCK_MANUFACTURERS.find((m) => m.id === id)?.name ?? null;
}
