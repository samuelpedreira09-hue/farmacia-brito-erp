/**
 * Actions mock da F2: mesma assinatura (input: unknown → ActionResult<Output>) e mesmas regras
 * das actions reais (validação com os schemas do contrato, mensagens pt-BR, semântica das views).
 * Trocadas pela action real em src/lib/ui/api.ts assim que o T2 entrega.
 */
import {
  createProductInput,
  daysUntil,
  fail,
  getExpiryStatus,
  getProductInput,
  listAlertsInput,
  listLotsInput,
  listMovementsInput,
  listProductsInput,
  ok,
  reverseMovementInput,
  registerLotMovementInput,
  signInInput,
  updateProductInput,
  writeOffExpiredInput,
  type ActionResult,
  type Alert,
  type AppRole,
  type DashboardSummary,
  type GetProductOutput,
  type GetSessionOutput,
  type ListAlertsOutput,
  type ListLotsOutput,
  type ListMovementsOutput,
  type ListOptionsOutput,
  type ListProductsOutput,
  type LotRow,
  type MovementRow,
  type Page,
  type Product,
  type ProductMutationOutput,
  type ProductRow,
  type ProductStock,
  type SessionInfo,
  type StockMovement,
  type WriteOffExpiredOutput,
} from "@/lib/contracts";
import type { z } from "zod";
import {
  addDaysIso,
  getMockDb,
  lotBalance,
  manufacturerName,
  MOCK_MANUFACTURERS,
  MOCK_SUPPLIERS,
  MOCK_USERS,
  userName,
  type MockDb,
} from "./store";

// ---------------------------------------------------------------------------
// Sessão simulada (até sair o F2-T2-01). Papel trocável para a vitrine e os testes.
// ---------------------------------------------------------------------------
let mockRole: AppRole = "admin";
export function setMockRole(role: AppRole): void {
  mockRole = role;
}
export function getMockRole(): AppRole {
  return mockRole;
}

const ROLE_USER: Record<AppRole, { id: string; name: string }> = {
  admin: MOCK_USERS.admin,
  pharmacist: MOCK_USERS.pharmacist,
  clerk: { id: "00000000-0000-4000-8000-000000000003", name: "Carlos Balconista" },
  stock_keeper: MOCK_USERS.stock_keeper,
};

const MOCK_LATENCY_MS = 180;
const delay = () =>
  process.env.NODE_ENV === "test" ? Promise.resolve() : new Promise((r) => setTimeout(r, MOCK_LATENCY_MS));

function validation(error: z.ZodError, message = "Confira os dados informados."): ActionResult<never> {
  const fields: Record<string, string[]> = {};
  for (const issue of error.issues) {
    if (issue.path.length) (fields[issue.path.join(".")] ??= []).push(issue.message);
  }
  return fail("VALIDATION", message, fields);
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

function paginate<T>(rows: T[], page: number, pageSize: number): Page<T> {
  const start = (page - 1) * pageSize;
  return { rows: rows.slice(start, start + pageSize), total: rows.length, page, pageSize };
}

function sortRows<T>(rows: T[], sort: { id: string; desc: boolean }[], fallback: (a: T, b: T) => number): T[] {
  const [first] = sort;
  if (!first) return [...rows].sort(fallback);
  const key = first.id as keyof T;
  return [...rows].sort((a, b) => {
    const va = a[key];
    const vb = b[key];
    let cmp: number;
    if (va == null && vb == null) cmp = 0;
    else if (va == null) cmp = 1;
    else if (vb == null) cmp = -1;
    else if (typeof va === "number" && typeof vb === "number") cmp = va - vb;
    else cmp = String(va).localeCompare(String(vb), "pt-BR");
    return (first.desc ? -cmp : cmp) || fallback(a, b);
  });
}

const RESTRICTED = new Set(["controlled", "antimicrobial"]);

// ---------------------------------------------------------------------------
// Derivações (espelham as views lot_balances / product_stock / v_lot_rows)
// ---------------------------------------------------------------------------
function lotRows(db: MockDb): LotRow[] {
  return db.lots.map((lot) => {
    const product = db.products.find((p) => p.id === lot.product_id)!;
    return {
      lot_id: lot.id,
      product_id: lot.product_id,
      lot_number: lot.lot_number,
      expires_on: lot.expires_on,
      balance: lotBalance(db, lot.id),
      expiry_status: getExpiryStatus(lot.expires_on, db.today),
      product_name: product.name,
      product_ean: product.ean,
      classification: product.classification,
      days_to_expiry: daysUntil(lot.expires_on, db.today),
      location:
        product.location_aisle || product.location_shelf
          ? [product.location_aisle, product.location_shelf].filter(Boolean).join(" · ")
          : null,
    };
  });
}

const fefoOrder = (db: MockDb) => (a: LotRow, b: LotRow) => {
  const la = db.lots.find((l) => l.id === a.lot_id)!;
  const lb = db.lots.find((l) => l.id === b.lot_id)!;
  return (
    a.expires_on.localeCompare(b.expires_on) ||
    la.created_at.localeCompare(lb.created_at) ||
    a.lot_number.localeCompare(b.lot_number)
  );
};

function productStock(db: MockDb, product: Product): ProductStock {
  const rows = lotRows(db).filter((r) => r.product_id === product.id);
  const sellableRows = rows.filter((r) => r.expiry_status !== "expired");
  const sellable = sellableRows.reduce((s, r) => s + r.balance, 0);
  const next = sellableRows
    .filter((r) => r.balance > 0)
    .map((r) => r.expires_on)
    .sort()[0];
  return {
    product_id: product.id,
    total_balance: rows.reduce((s, r) => s + r.balance, 0),
    sellable_balance: sellable,
    next_expiry: next ?? null,
    min_stock: product.min_stock,
    below_min: sellable < product.min_stock,
  };
}

function toProductRow(db: MockDb, product: Product): ProductRow {
  const stock = productStock(db, product);
  return {
    id: product.id,
    ean: product.ean,
    name: product.name,
    active_ingredient: product.active_ingredient,
    presentation: product.presentation,
    classification: product.classification,
    controlled_list: product.controlled_list,
    sale_price: product.sale_price,
    pmc: product.pmc,
    min_stock: product.min_stock,
    active: product.active,
    manufacturer_name: manufacturerName(product.manufacturer_id),
    location:
      product.location_aisle || product.location_shelf
        ? [product.location_aisle, product.location_shelf].filter(Boolean).join(" · ")
        : null,
    total_balance: stock.total_balance,
    sellable_balance: stock.sellable_balance,
    next_expiry: stock.next_expiry,
    below_min: stock.below_min,
  };
}

function matchesQuery(q: string | undefined, fields: (string | null)[], ean: string | null): boolean {
  if (!q) return true;
  const term = normalize(q);
  if (/^\d+$/.test(term) && ean === term) return true;
  return fields.some((f) => f !== null && normalize(f).includes(term));
}

// ---------------------------------------------------------------------------
// auth.getSession (mock)
// ---------------------------------------------------------------------------
/** Senha única das contas de demonstração (mock). Contas: admin|pharmacist|clerk|stock_keeper@farmaciabrito.dev */
export const MOCK_PASSWORD = "farmacia123";
// Mock começa logado: sem proxy no modo mock, as telas abrem direto (vitrine, prints).
let mockSignedIn = true;

function mockSession(): SessionInfo {
  const user = ROLE_USER[mockRole];
  return {
    user_id: user.id,
    email: `${mockRole}@farmaciabrito.dev`,
    profile: {
      id: user.id,
      full_name: user.name,
      role: mockRole,
      crf_number: mockRole === "pharmacist" ? "12345" : null,
      crf_uf: mockRole === "pharmacist" ? "BA" : null,
      active: true,
    },
  };
}

export async function mockGetSession(): Promise<ActionResult<GetSessionOutput>> {
  return ok(mockSignedIn ? mockSession() : null);
}

export async function mockSignIn(input: unknown): Promise<ActionResult<SessionInfo>> {
  await delay();
  const parsed = signInInput.safeParse(input);
  if (!parsed.success) return validation(parsed.error, "Confira o e-mail e a senha.");
  const [local, domain] = parsed.data.email.toLowerCase().split("@");
  const role = (["admin", "pharmacist", "clerk", "stock_keeper"] as const).find((r) => r === local);
  if (!role || domain !== "farmaciabrito.dev" || parsed.data.password !== MOCK_PASSWORD) {
    return fail("UNAUTHENTICATED", "E-mail ou senha incorretos");
  }
  mockRole = role;
  mockSignedIn = true;
  return ok(mockSession());
}

export async function mockSignOut(): Promise<ActionResult<null>> {
  await delay();
  mockSignedIn = false;
  return ok(null);
}

/** Só para testes: volta ao estado inicial (logado como admin). */
export function resetMockSession(): void {
  mockSignedIn = true;
  mockRole = "admin";
}

// ---------------------------------------------------------------------------
// products.*
// ---------------------------------------------------------------------------
export async function mockListProducts(input: unknown): Promise<ActionResult<ListProductsOutput>> {
  await delay();
  const parsed = listProductsInput.safeParse(input);
  if (!parsed.success) return validation(parsed.error);
  const q = parsed.data;
  const db = getMockDb();
  const rows = db.products
    .filter((p) => matchesQuery(q.q, [p.name, p.active_ingredient], p.ean))
    .filter((p) => !q.classification?.length || q.classification.includes(p.classification))
    .filter((p) => q.active === undefined || p.active === q.active)
    .filter((p) => !q.manufacturer_id || p.manufacturer_id === q.manufacturer_id)
    .map((p) => toProductRow(db, p))
    .filter((r) => q.below_min === undefined || r.below_min === q.below_min);
  const sorted = sortRows(rows, q.sort, (a, b) => a.name.localeCompare(b.name, "pt-BR"));
  return ok(paginate(sorted, q.page, q.pageSize));
}

export async function mockGetProduct(input: unknown): Promise<ActionResult<GetProductOutput>> {
  await delay();
  const parsed = getProductInput.safeParse(input);
  if (!parsed.success) return validation(parsed.error);
  const db = getMockDb();
  const product = db.products.find((p) => p.id === parsed.data.id);
  if (!product) return fail("NOT_FOUND", "Produto não encontrado.");
  const lots = lotRows(db)
    .filter((r) => r.product_id === product.id && r.balance > 0)
    .sort(fefoOrder(db));
  return ok({ product: { ...product }, stock: productStock(db, product), lots });
}

const PRICE_FIELDS = ["cost_price", "sale_price", "pmc"] as const;

export async function mockCreateProduct(input: unknown): Promise<ActionResult<ProductMutationOutput>> {
  await delay();
  if (mockRole === "clerk") return fail("FORBIDDEN", "Seu perfil não tem permissão para esta operação.");
  const parsed = createProductInput.safeParse(input);
  if (!parsed.success) return validation(parsed.error);
  const data = parsed.data;
  const db = getMockDb();
  if (data.ean && db.products.some((p) => p.ean === data.ean)) {
    return fail("CONFLICT", "Já existe um produto com este código de barras.", {
      ean: ["Já existe um produto com este código de barras."],
    });
  }
  const now = new Date().toISOString();
  const product: Product = {
    id: crypto.randomUUID(),
    ean: data.ean ?? null,
    name: data.name,
    active_ingredient: data.active_ingredient ?? null,
    manufacturer_id: data.manufacturer_id ?? null,
    presentation: data.presentation ?? null,
    anvisa_registry: data.anvisa_registry ?? null,
    ncm: data.ncm ?? null,
    classification: data.classification,
    controlled_list: data.controlled_list ?? null,
    cost_price: data.cost_price ?? 0,
    sale_price: data.sale_price ?? 0,
    pmc: data.pmc ?? null,
    min_stock: data.min_stock,
    location_aisle: data.location_aisle ?? null,
    location_shelf: data.location_shelf ?? null,
    active: true,
    created_at: now,
    updated_at: now,
  };
  db.products.push(product);
  return ok({ ...product });
}

export async function mockUpdateProduct(input: unknown): Promise<ActionResult<ProductMutationOutput>> {
  await delay();
  if (mockRole === "clerk") return fail("FORBIDDEN", "Seu perfil não tem permissão para esta operação.");
  const parsed = updateProductInput.safeParse(input);
  if (!parsed.success) return validation(parsed.error);
  const { id, ...changes } = parsed.data;
  const db = getMockDb();
  const index = db.products.findIndex((p) => p.id === id);
  const current = db.products[index];
  if (!current) return fail("NOT_FOUND", "Produto não encontrado.");

  const priceChanged = PRICE_FIELDS.some(
    (field) => changes[field] !== undefined && changes[field] !== current[field],
  );
  if (priceChanged && mockRole !== "admin") {
    // Mesmo comportamento do banco: P0003 → RT_REQUIRED com a mensagem do trigger.
    return fail("RT_REQUIRED", "Alteração de preço é exclusiva do administrador/gerente.");
  }

  const next: Product = {
    ...current,
    ...Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)),
    updated_at: new Date().toISOString(),
  };
  if ((next.classification === "controlled") !== !!next.controlled_list) {
    return fail("VALIDATION", "Confira os dados informados.", {
      controlled_list: ["Controlado exige a lista da Portaria 344/98 (e só controlado tem lista)"],
    });
  }
  if (next.pmc !== null && next.sale_price > next.pmc) {
    return fail("VALIDATION", "Confira os dados informados.", {
      sale_price: ["Preço de venda não pode passar do PMC"],
    });
  }
  if (next.ean && db.products.some((p) => p.id !== id && p.ean === next.ean)) {
    return fail("CONFLICT", "Já existe um produto com este código de barras.", {
      ean: ["Já existe um produto com este código de barras."],
    });
  }
  db.products[index] = next;
  return ok({ ...next });
}

// ---------------------------------------------------------------------------
// catalog.*
// ---------------------------------------------------------------------------
const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, "pt-BR");

export async function mockListManufacturers(): Promise<ActionResult<ListOptionsOutput>> {
  await delay();
  return ok(MOCK_MANUFACTURERS.map((m) => ({ id: m.id, label: m.name })).sort(byLabel));
}

export async function mockListSuppliers(): Promise<ActionResult<ListOptionsOutput>> {
  await delay();
  return ok(MOCK_SUPPLIERS.map((s) => ({ id: s.id, label: s.name })).sort(byLabel));
}

// ---------------------------------------------------------------------------
// stock.* (as reais já existem; estes servem à vitrine e ao modo mock)
// ---------------------------------------------------------------------------
export async function mockListLots(input: unknown): Promise<ActionResult<ListLotsOutput>> {
  await delay();
  const parsed = listLotsInput.safeParse(input);
  if (!parsed.success) return validation(parsed.error);
  const q = parsed.data;
  const db = getMockDb();
  const rows = lotRows(db)
    .filter((r) => !q.product_id || r.product_id === q.product_id)
    .filter((r) => !q.lot_id || r.lot_id === q.lot_id)
    .filter((r) => !q.expiry_status?.length || q.expiry_status.includes(r.expiry_status))
    .filter((r) => !q.only_with_balance || r.balance > 0)
    .filter((r) => {
      if (!q.q) return true;
      const term = normalize(q.q);
      return (
        normalize(r.product_name).includes(term) ||
        normalize(r.lot_number).includes(term) ||
        (/^\d+$/.test(term) && r.product_ean === term)
      );
    });
  const sorted = sortRows(rows, q.sort, fefoOrder(db));
  return ok(paginate(sorted, q.page, q.pageSize));
}

export async function mockListMovements(input: unknown): Promise<ActionResult<ListMovementsOutput>> {
  await delay();
  const parsed = listMovementsInput.safeParse(input);
  if (!parsed.success) return validation(parsed.error);
  const q = parsed.data;
  const db = getMockDb();
  const rows: MovementRow[] = db.movements
    .filter((m) => !q.product_id || m.product_id === q.product_id)
    .filter((m) => !q.lot_id || m.lot_id === q.lot_id)
    .filter((m) => !q.types?.length || q.types.includes(m.type))
    .filter((m) => !q.from || m.occurred_at.slice(0, 10) >= q.from)
    .filter((m) => !q.to || m.occurred_at.slice(0, 10) <= q.to)
    .map((m) => ({
      ...m,
      lot_number: db.lots.find((l) => l.id === m.lot_id)!.lot_number,
      product_name: db.products.find((p) => p.id === m.product_id)!.name,
      user_name: userName(m.user_id),
    }));
  const sorted = sortRows(rows, q.sort, (a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.id - a.id);
  return ok(paginate(sorted, q.page, q.pageSize));
}

function pushMovement(db: MockDb, mv: Omit<StockMovement, "id" | "user_id" | "occurred_at">): StockMovement {
  const movement: StockMovement = {
    ...mv,
    id: db.nextMovementId++,
    user_id: ROLE_USER[mockRole].id,
    occurred_at: new Date().toISOString(),
  };
  db.movements.push(movement);
  return movement;
}

const EMPTY_LINKS = {
  sale_id: null,
  dispensation_id: null,
  nfe_import_id: null,
  inventory_count_id: null,
  transfer_group: null,
} as const;

export async function mockWriteOffExpired(input: unknown): Promise<ActionResult<WriteOffExpiredOutput>> {
  await delay();
  if (mockRole === "clerk") return fail("FORBIDDEN", "Seu perfil não tem permissão para esta operação.");
  const parsed = writeOffExpiredInput.safeParse(input ?? {});
  if (!parsed.success) return validation(parsed.error);
  const db = getMockDb();
  if (parsed.data.lot_id && !db.lots.some((l) => l.id === parsed.data.lot_id)) {
    return fail("NOT_FOUND", "Lote não encontrado.");
  }
  const expired = lotRows(db).filter(
    (r) =>
      r.expiry_status === "expired" &&
      r.balance > 0 &&
      (!parsed.data.lot_id || r.lot_id === parsed.data.lot_id),
  );
  const skipped = mockRole === "pharmacist" ? [] : expired.filter((r) => RESTRICTED.has(r.classification));
  const skippedIds = new Set(skipped.map((r) => r.lot_id));
  const movements = expired
    .filter((r) => !skippedIds.has(r.lot_id))
    .map((r) =>
      pushMovement(db, {
        ...EMPTY_LINKS,
        lot_id: r.lot_id,
        product_id: r.product_id,
        type: "expiry",
        quantity: -r.balance,
        reason: parsed.data.reason,
        reverses_movement_id: null,
      }),
    );
  return ok({ movements, skipped_rt_required: [...skippedIds] });
}

/** stock.registerLotMovement (mock): perda/ajuste por lote. Controlado/antimicrobiano: só RT e, em perda, motivo oficial. */
export async function mockRegisterLotMovement(input: unknown): Promise<ActionResult<StockMovement>> {
  await delay();
  const parsed = registerLotMovementInput.safeParse(input);
  if (!parsed.success) return validation(parsed.error);
  const data = parsed.data;
  const db = getMockDb();
  const lot = db.lots.find((l) => l.id === data.lot_id);
  if (!lot) return fail("NOT_FOUND", "Lote não encontrado.");
  const product = db.products.find((p) => p.id === lot.product_id)!;
  const restricted = product.classification === "controlled" || product.classification === "antimicrobial";
  if (restricted && data.type === "loss" && data.loss_reason_code === undefined) {
    return fail("BUSINESS_RULE", "Perda de controlado/antimicrobiano exige o motivo oficial (SNGPC).");
  }
  if (restricted && mockRole !== "pharmacist") {
    return fail("RT_REQUIRED", "Movimentação de controlado/antimicrobiano exige o farmacêutico RT.");
  }
  if (lotBalance(db, lot.id) + data.quantity < 0) return fail("BUSINESS_RULE", "Saldo do lote ficaria negativo.");
  const mv: StockMovement = {
    id: db.nextMovementId++,
    lot_id: lot.id,
    product_id: lot.product_id,
    type: data.type,
    quantity: data.quantity,
    reason: data.reason,
    user_id: ROLE_USER[mockRole].id,
    occurred_at: new Date().toISOString(),
    sale_id: null,
    dispensation_id: null,
    nfe_import_id: null,
    inventory_count_id: null,
    transfer_group: null,
    reverses_movement_id: null,
    loss_reason_code: data.loss_reason_code ?? null,
  };
  db.movements.push(mv);
  return ok(mv);
}

export async function mockReverseMovement(input: unknown): Promise<ActionResult<StockMovement>> {
  await delay();
  const parsed = reverseMovementInput.safeParse(input);
  if (!parsed.success) return validation(parsed.error);
  const db = getMockDb();
  const original = db.movements.find((m) => m.id === parsed.data.movement_id);
  if (!original) return fail("NOT_FOUND", "Movimentação não encontrada.");
  if (original.reverses_movement_id !== null) {
    return fail("BUSINESS_RULE", "Não é possível estornar um estorno.");
  }
  if (db.movements.some((m) => m.reverses_movement_id === original.id)) {
    return fail("CONFLICT", "Esta movimentação já foi estornada.");
  }
  const product = db.products.find((p) => p.id === original.product_id)!;
  if (RESTRICTED.has(product.classification) && mockRole !== "pharmacist") {
    return fail("RT_REQUIRED", "Esta operação exige o farmacêutico responsável técnico.");
  }
  if (lotBalance(db, original.lot_id) - original.quantity < 0) {
    return fail("INSUFFICIENT_STOCK", "O estorno deixaria o saldo do lote negativo.");
  }
  return ok(
    pushMovement(db, {
      ...EMPTY_LINKS,
      lot_id: original.lot_id,
      product_id: original.product_id,
      type: original.type,
      quantity: -original.quantity,
      reason: parsed.data.reason,
      reverses_movement_id: original.id,
    }),
  );
}

// ---------------------------------------------------------------------------
// alerts.list (ADR-009)
// ---------------------------------------------------------------------------
const SEVERITY: Record<Alert["kind"], Alert["severity"]> = {
  expired_with_stock: "high",
  out_of_stock: "high",
  expiry_critical: "medium",
  below_min: "medium",
  expiry_warning: "low",
};

export async function mockListAlerts(input: unknown): Promise<ActionResult<ListAlertsOutput>> {
  await delay();
  const parsed = listAlertsInput.safeParse(input ?? {});
  if (!parsed.success) return validation(parsed.error);
  const db = getMockDb();
  const alerts: Alert[] = [];
  for (const r of lotRows(db)) {
    if (r.balance <= 0) continue;
    const kind =
      r.expiry_status === "expired"
        ? "expired_with_stock"
        : r.expiry_status === "critical"
          ? "expiry_critical"
          : r.expiry_status === "warning"
            ? "expiry_warning"
            : null;
    if (!kind) continue;
    const product = db.products.find((p) => p.id === r.product_id)!;
    alerts.push({
      kind,
      product_id: r.product_id,
      product_name: r.product_name,
      lot_id: r.lot_id,
      lot_number: r.lot_number,
      expires_on: r.expires_on,
      days_to_expiry: r.days_to_expiry,
      balance: r.balance,
      min_stock: product.min_stock,
      severity: SEVERITY[kind],
    });
  }
  for (const product of db.products.filter((p) => p.active && p.min_stock > 0)) {
    const stock = productStock(db, product);
    const kind = stock.sellable_balance === 0 ? "out_of_stock" : stock.below_min ? "below_min" : null;
    if (!kind) continue;
    alerts.push({
      kind,
      product_id: product.id,
      product_name: product.name,
      lot_id: null,
      lot_number: null,
      expires_on: null,
      days_to_expiry: null,
      balance: stock.sellable_balance,
      min_stock: product.min_stock,
      severity: SEVERITY[kind],
    });
  }
  const kinds = parsed.data.kinds;
  return ok(alerts.filter((a) => !kinds?.length || kinds.includes(a.kind)).slice(0, parsed.data.limit));
}

// ---------------------------------------------------------------------------
// dashboard.getSummary (mesma semântica de dashboard_summary)
// ---------------------------------------------------------------------------
function mondayOf(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  const dow = (dt.getUTCDay() + 6) % 7; // 0 = segunda
  return addDaysIso(iso, -dow);
}

export async function mockGetDashboardSummary(): Promise<ActionResult<DashboardSummary>> {
  await delay();
  const db = getMockDb();
  const today = db.today;
  const unitCost = (lotId: string) => {
    const lot = db.lots.find((l) => l.id === lotId)!;
    return lot.unit_cost ?? db.products.find((p) => p.id === lot.product_id)!.cost_price;
  };
  const lb = lotRows(db)
    .filter((r) => r.balance > 0)
    .map((r) => ({ ...r, days: r.days_to_expiry, cost: unitCost(r.lot_id) }));
  const count = (pred: (r: (typeof lb)[number]) => boolean) => lb.filter(pred).length;

  const monthStart = `${today.slice(0, 8)}01`;
  const losses = db.movements
    .filter((m) => (m.type === "loss" || m.type === "expiry") && m.occurred_at.slice(0, 10) >= monthStart)
    .reduce((s, m) => s + -m.quantity * unitCost(m.lot_id), 0);

  const firstWeek = mondayOf(today);
  const expiry_timeline = Array.from({ length: 12 }, (_, g) => {
    const start = addDaysIso(firstWeek, 7 * g);
    const end = addDaysIso(start, 7);
    const inWeek = lb.filter((r) => r.expires_on >= start && r.expires_on < end && r.days >= 0);
    return {
      week_start: start,
      lots: inWeek.length,
      units: inWeek.reduce((s, r) => s + r.balance, 0),
      value: inWeek.reduce((s, r) => s + r.balance * r.cost, 0),
    };
  });

  const stocks = db.products.map((p) => ({ product: p, stock: productStock(db, p) }));
  const top_idle = stocks
    .filter(({ product, stock }) => product.active && stock.sellable_balance > 0)
    .map(({ product, stock }) => {
      const own = db.movements.filter((m) => m.product_id === product.id);
      const lastSale = own.filter((m) => m.type === "sale").map((m) => m.occurred_at).sort().at(-1);
      const firstEntry = own.filter((m) => m.type === "entry").map((m) => m.occurred_at).sort()[0];
      const ref = (lastSale ?? firstEntry)!.slice(0, 10);
      return {
        product_id: product.id,
        product_name: product.name,
        days_without_sale: daysUntil(today, ref),
        balance: stock.sellable_balance,
        value: lb
          .filter((r) => r.product_id === product.id && r.days >= 0)
          .reduce((s, r) => s + r.balance * r.cost, 0),
      };
    })
    .sort((a, b) => b.days_without_sale - a.days_without_sale || b.value - a.value)
    .slice(0, 10);

  return ok({
    stock_value: lb.reduce((s, r) => s + r.balance * r.cost, 0),
    expiring_30: count((r) => r.days >= 0 && r.days <= 30),
    expiring_60: count((r) => r.days >= 0 && r.days <= 60),
    expiring_90: count((r) => r.days >= 0 && r.days <= 90),
    losses_month_value: losses,
    stockouts: stocks.filter(({ product, stock }) => product.active && product.min_stock > 0 && stock.sellable_balance === 0).length,
    expiry_timeline,
    action_today: {
      expired_to_remove: count((r) => r.days < 0),
      below_min: stocks.filter(({ product, stock }) => product.active && stock.sellable_balance > 0 && stock.sellable_balance < product.min_stock).length,
      controlled_pending: 2,
    },
    top_idle,
  });
}
