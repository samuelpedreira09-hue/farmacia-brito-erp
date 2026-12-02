/**
 * Cliente único de actions para as telas. Cada nome do contrato (ACTIONS / ACTIONS_F2) aponta para
 * a server action real (import dinâmico: o bundle das telas não carrega código de servidor).
 *
 * FALHA FECHADA: fora do modo explícito NEXT_PUBLIC_DATA_SOURCE=mock, nome sem loader em SERVER
 * retorna INTERNAL ("Função indisponível") — nunca cai no mock. Os mocks tipados (mesma assinatura)
 * só existem no modo mock: vitrine, prints e dev sem Supabase.
 */
import {
  fail,
  type AbcRow,
  type ActionResult,
  type CreateDispensationOutput,
  type Dispensation,
  type FinalizeDispensationOutput,
  type ListDispensationsOutput,
  type LossRow,
  type PurchaseSuggestionRow,
  type TurnoverRow,
} from "@/lib/contracts";
import * as adminMocks from "./mocks/admin";
import * as dispensationMocks from "./mocks/dispensation";
import * as reportMocks from "./mocks/reports";
import * as mocks from "./mocks/actions";
import { mockSearchProducts } from "./mocks/products";

type AuthActions = typeof import("@/server/actions/auth");
type ProductActions = typeof import("@/server/actions/products");
type CatalogActions = typeof import("@/server/actions/catalog");
type StockActions = typeof import("@/server/actions/stock");
type AlertActions = typeof import("@/server/actions/alerts");
type DashboardActions = typeof import("@/server/actions/dashboard");
type NfeActions = typeof import("@/server/actions/nfe");
type SalesActions = typeof import("@/server/actions/sales");
type InventoryActions = typeof import("@/server/actions/inventory");
type AuditActions = typeof import("@/server/actions/audit");
type UserActions = typeof import("@/server/actions/users");
type SngpcActions = typeof import("@/server/actions/sngpc");

/** Tipo de saída (T de ActionResult<T>) inferido da própria server action — mock e tela seguem o real. */
type Out<F> = F extends (...args: never[]) => Promise<ActionResult<infer T>> ? T : never;

export interface ActionOutputs {
  "auth.signIn": Out<AuthActions["signIn"]>;
  "auth.signOut": Out<AuthActions["signOut"]>;
  "auth.getSession": Out<AuthActions["getSession"]>;
  "products.search": Out<ProductActions["searchProducts"]>;
  "products.getByEan": Out<ProductActions["getByEan"]>;
  "products.list": Out<ProductActions["listProducts"]>;
  "products.get": Out<ProductActions["getProduct"]>;
  "products.create": Out<ProductActions["createProduct"]>;
  "products.update": Out<ProductActions["updateProduct"]>;
  "catalog.listManufacturers": Out<CatalogActions["listManufacturers"]>;
  "catalog.listSuppliers": Out<CatalogActions["listSuppliers"]>;
  "stock.registerEntry": Out<StockActions["registerEntry"]>;
  "stock.planFefo": Out<StockActions["planFefo"]>;
  "stock.consumeFefo": Out<StockActions["consumeFefo"]>;
  "stock.registerLotMovement": Out<StockActions["registerLotMovement"]>;
  "stock.reverseMovement": Out<StockActions["reverseMovement"]>;
  "stock.writeOffExpired": Out<StockActions["writeOffExpired"]>;
  "stock.listLots": Out<StockActions["listLots"]>;
  "stock.listMovements": Out<StockActions["listMovements"]>;
  "alerts.list": Out<AlertActions["listAlerts"]>;
  "dashboard.getSummary": Out<DashboardActions["getDashboardSummary"]>;
  "nfe.upload": Out<NfeActions["uploadNfe"]>;
  "nfe.get": Out<NfeActions["getNfeImport"]>;
  "nfe.confirm": Out<NfeActions["confirmNfe"]>;
  "nfe.cancel": Out<NfeActions["cancelNfe"]>;
  "nfe.list": Out<NfeActions["listNfeImports"]>;
  "sales.register": Out<SalesActions["registerSale"]>;
  "sales.cancel": Out<SalesActions["cancelSale"]>;
  "inventory.start": Out<InventoryActions["startInventory"]>;
  "inventory.get": Out<InventoryActions["getInventory"]>;
  "inventory.recordCount": Out<InventoryActions["recordInventoryCount"]>;
  "inventory.close": Out<InventoryActions["closeInventory"]>;
  // F3 (api-f3.ts): tipos do contrato (as RPCs devolvem JSON; o contrato é a fonte da verdade).
  "dispensation.create": CreateDispensationOutput;
  "dispensation.finalize": FinalizeDispensationOutput;
  "dispensation.cancel": Dispensation;
  "dispensation.list": ListDispensationsOutput;
  // F3 (api-f3.ts, relatórios): agregados calculados pelas RPCs report_* (ADR-021).
  "reports.abc": AbcRow[];
  "reports.turnover": TurnoverRow[];
  "reports.losses": LossRow[];
  "reports.purchaseSuggestion": PurchaseSuggestionRow[];
  // F3 (api-f3.ts, admin/SNGPC): actions reais; tipos inferidos do servidor (mesmo padrão de reports.*).
  "audit.list": Out<AuditActions["listAudit"]>;
  "users.list": Out<UserActions["listUsers"]>;
  "users.invite": Out<UserActions["inviteUser"]>;
  "users.update": Out<UserActions["updateUser"]>;
  "sngpc.generateMovement": Out<SngpcActions["generateSngpcMovement"]>;
  "sngpc.generateInventory": Out<SngpcActions["generateSngpcInventory"]>;
  "sngpc.list": Out<SngpcActions["listSngpcExports"]>;
  "sngpc.getXml": Out<SngpcActions["getSngpcXml"]>;
  "sngpc.updateStatus": Out<SngpcActions["updateSngpcStatus"]>;
  "sngpc.updateSettings": Out<SngpcActions["updateSngpcSettings"]>;
  "sngpc.getSettings": Out<SngpcActions["getSngpcSettings"]>;
}
export type ActionName = keyof ActionOutputs;
type Impl<K extends ActionName> = (input?: unknown) => Promise<ActionResult<ActionOutputs[K]>>;
type Loader<K extends ActionName> = () => Promise<Impl<K>>;

/** Mocks tipados (só no modo mock). Nome sem mock também falha fechado no modo mock. */
const MOCKS: { [K in ActionName]?: Impl<K> } = {
  "auth.signIn": mocks.mockSignIn,
  "auth.signOut": mocks.mockSignOut,
  "auth.getSession": mocks.mockGetSession,
  "products.list": mocks.mockListProducts,
  "products.get": mocks.mockGetProduct,
  "products.create": mocks.mockCreateProduct,
  "products.update": mocks.mockUpdateProduct,
  "products.search": mockSearchProducts,
  "catalog.listManufacturers": mocks.mockListManufacturers,
  "catalog.listSuppliers": mocks.mockListSuppliers,
  "stock.listLots": mocks.mockListLots,
  "stock.listMovements": mocks.mockListMovements,
  "stock.writeOffExpired": mocks.mockWriteOffExpired,
  "stock.reverseMovement": mocks.mockReverseMovement,
  "stock.registerLotMovement": mocks.mockRegisterLotMovement,
  "alerts.list": mocks.mockListAlerts,
  "dashboard.getSummary": mocks.mockGetDashboardSummary,
  "dispensation.create": dispensationMocks.mockCreateDispensation,
  "dispensation.finalize": dispensationMocks.mockFinalizeDispensation,
  "dispensation.cancel": dispensationMocks.mockCancelDispensation,
  "dispensation.list": dispensationMocks.mockListDispensations,
  "reports.abc": reportMocks.mockReportAbc,
  "reports.turnover": reportMocks.mockReportTurnover,
  "reports.losses": reportMocks.mockReportLosses,
  "reports.purchaseSuggestion": reportMocks.mockReportPurchaseSuggestion,
  "audit.list": adminMocks.mockListAudit,
  "users.list": adminMocks.mockListUsers,
  "users.invite": adminMocks.mockInviteUser,
  "users.update": adminMocks.mockUpdateUser,
  "sngpc.generateMovement": adminMocks.mockGenerateSngpcMovement,
  "sngpc.generateInventory": adminMocks.mockGenerateSngpcInventory,
  "sngpc.list": adminMocks.mockListSngpcExports,
  "sngpc.getXml": adminMocks.mockGetSngpcXml,
  "sngpc.updateStatus": adminMocks.mockUpdateSngpcStatus,
  "sngpc.updateSettings": adminMocks.mockUpdateSngpcSettings,
  "sngpc.getSettings": adminMocks.mockGetSngpcSettings,
};

const auth = () => import("@/server/actions/auth");
const products = () => import("@/server/actions/products");
const catalog = () => import("@/server/actions/catalog");
const stock = () => import("@/server/actions/stock");
const nfe = () => import("@/server/actions/nfe");
const sales = () => import("@/server/actions/sales");
const inventory = () => import("@/server/actions/inventory");
const dispensation = () => import("@/server/actions/dispensation");
const reports = () => import("@/server/actions/reports");
const audit = () => import("@/server/actions/audit");
const users = () => import("@/server/actions/users");
const sngpc = () => import("@/server/actions/sngpc");

/** Server actions reais (src/server/actions). */
export const SERVER: { [K in ActionName]?: Loader<K> } = {
  "auth.signIn": async () => (await auth()).signIn,
  "auth.signOut": async () => (await auth()).signOut,
  "auth.getSession": async () => (await auth()).getSession,
  "products.search": async () => (await products()).searchProducts,
  "products.getByEan": async () => (await products()).getByEan,
  "products.list": async () => (await products()).listProducts,
  "products.get": async () => (await products()).getProduct,
  "products.create": async () => (await products()).createProduct,
  "products.update": async () => (await products()).updateProduct,
  "catalog.listManufacturers": async () => (await catalog()).listManufacturers,
  "catalog.listSuppliers": async () => (await catalog()).listSuppliers,
  "stock.registerEntry": async () => (await stock()).registerEntry,
  "stock.planFefo": async () => (await stock()).planFefo,
  "stock.consumeFefo": async () => (await stock()).consumeFefo,
  "stock.registerLotMovement": async () => (await stock()).registerLotMovement,
  "stock.reverseMovement": async () => (await stock()).reverseMovement,
  "stock.writeOffExpired": async () => (await stock()).writeOffExpired,
  "stock.listLots": async () => (await stock()).listLots,
  "stock.listMovements": async () => (await stock()).listMovements,
  "alerts.list": async () => (await import("@/server/actions/alerts")).listAlerts,
  "dashboard.getSummary": async () => (await import("@/server/actions/dashboard")).getDashboardSummary,
  "nfe.upload": async () => (await nfe()).uploadNfe,
  "nfe.get": async () => (await nfe()).getNfeImport,
  "nfe.confirm": async () => (await nfe()).confirmNfe,
  "nfe.cancel": async () => (await nfe()).cancelNfe,
  "nfe.list": async () => (await nfe()).listNfeImports,
  "sales.register": async () => (await sales()).registerSale,
  "sales.cancel": async () => (await sales()).cancelSale,
  "inventory.start": async () => (await inventory()).startInventory,
  "inventory.get": async () => (await inventory()).getInventory,
  "inventory.recordCount": async () => (await inventory()).recordInventoryCount,
  "inventory.close": async () => (await inventory()).closeInventory,
  "dispensation.create": async () => (await dispensation()).createDispensation,
  "dispensation.finalize": async () => (await dispensation()).finalizeDispensation,
  "dispensation.cancel": async () => (await dispensation()).cancelDispensation,
  "dispensation.list": async () => (await dispensation()).listDispensations,
  "reports.abc": async () => (await reports()).reportAbc,
  "reports.turnover": async () => (await reports()).reportTurnover,
  "reports.losses": async () => (await reports()).reportLosses,
  "reports.purchaseSuggestion": async () => (await reports()).reportPurchaseSuggestion,
  "audit.list": async () => (await audit()).listAudit,
  "users.list": async () => (await users()).listUsers,
  "users.invite": async () => (await users()).inviteUser,
  "users.update": async () => (await users()).updateUser,
  "sngpc.generateMovement": async () => (await sngpc()).generateSngpcMovement,
  "sngpc.generateInventory": async () => (await sngpc()).generateSngpcInventory,
  "sngpc.list": async () => (await sngpc()).listSngpcExports,
  "sngpc.getXml": async () => (await sngpc()).getSngpcXml,
  "sngpc.updateStatus": async () => (await sngpc()).updateSngpcStatus,
  "sngpc.updateSettings": async () => (await sngpc()).updateSngpcSettings,
  "sngpc.getSettings": async () => (await sngpc()).getSngpcSettings,
};

export const UNAVAILABLE_MESSAGE = "Função indisponível";

export type DataSource = "mock" | "server";

/** Só o valor explícito "mock" liga os mocks; qualquer outro valor (ou ausência) = servidor. */
export function resolveDataSource(value: string | undefined = process.env.NEXT_PUBLIC_DATA_SOURCE): DataSource {
  return value === "mock" ? "mock" : "server";
}

export const DATA_SOURCE: DataSource = resolveDataSource();

/** true só no modo mock explícito (selo "Dados de demonstração", dica de senha demo). */
export function isMocked(_name?: ActionName, source: DataSource = DATA_SOURCE): boolean {
  return source === "mock";
}

/** Resolve a implementação (null = indisponível → falha fechada). Exportado para o teste do registry. */
export async function resolveAction<K extends ActionName>(
  name: K,
  source: DataSource = DATA_SOURCE,
): Promise<Impl<K> | null> {
  if (source === "mock") return (MOCKS[name] as Impl<K> | undefined) ?? null;
  const loader = SERVER[name] as Loader<K> | undefined;
  return loader ? loader() : null;
}

export async function callAction<K extends ActionName>(
  name: K,
  input?: unknown,
  source: DataSource = DATA_SOURCE,
): Promise<ActionResult<ActionOutputs[K]>> {
  const impl = await resolveAction(name, source);
  if (!impl) return fail("INTERNAL", UNAVAILABLE_MESSAGE);
  return impl(input);
}
