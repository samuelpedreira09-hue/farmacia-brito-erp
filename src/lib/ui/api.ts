/**
 * Cliente único de actions para as telas. Cada nome do contrato (ACTIONS / ACTIONS_F2) aponta para
 * a server action real quando ela já está no main, senão para o mock tipado com a MESMA assinatura.
 * Trocar mock → real = mudar uma linha em SERVER (sem tocar nas telas).
 *
 * NEXT_PUBLIC_DATA_SOURCE=mock força todos os mocks (vitrine, prints e dev sem login).
 * As actions reais são importadas sob demanda (import dinâmico): o bundle das telas não carrega
 * código de servidor e os testes de UI não precisam de Supabase.
 */
import type {
  ActionResult,
  DashboardSummary,
  GetProductOutput,
  GetSessionOutput,
  ListAlertsOutput,
  ListLotsOutput,
  ListMovementsOutput,
  ListOptionsOutput,
  ListProductsOutput,
  ProductMutationOutput,
  SearchProductsOutput,
  SessionInfo,
  StockMovement,
  WriteOffExpiredOutput,
} from "@/lib/contracts";
import * as mocks from "./mocks/actions";
import { mockSearchProducts } from "./mocks/products";

/** Saída de cada action. A entrada é sempre `unknown` e validada pela action com o schema do contrato. */
export interface ActionOutputs {
  "auth.signIn": SessionInfo;
  "auth.signOut": null;
  "auth.getSession": GetSessionOutput;
  "products.list": ListProductsOutput;
  "products.get": GetProductOutput;
  "products.create": ProductMutationOutput;
  "products.update": ProductMutationOutput;
  "products.search": SearchProductsOutput;
  "catalog.listManufacturers": ListOptionsOutput;
  "catalog.listSuppliers": ListOptionsOutput;
  "stock.listLots": ListLotsOutput;
  "stock.listMovements": ListMovementsOutput;
  "stock.writeOffExpired": WriteOffExpiredOutput;
  "stock.reverseMovement": StockMovement;
  "alerts.list": ListAlertsOutput;
  "dashboard.getSummary": DashboardSummary;
}
export type ActionName = keyof ActionOutputs;
type Impl<K extends ActionName> = (input: unknown) => Promise<ActionResult<ActionOutputs[K]>>;
type Registry = { [K in ActionName]: Impl<K> };
type Loader<K extends ActionName> = () => Promise<Impl<K>>;

const MOCKS: Registry = {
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
  "alerts.list": mocks.mockListAlerts,
  "dashboard.getSummary": mocks.mockGetDashboardSummary,
};

/** Actions reais já no main (src/server/actions). As demais seguem no mock até o T2 entregar. */
const SERVER: { [K in ActionName]?: Loader<K> } = {
  "products.search": async () => (await import("@/server/actions/products")).searchProducts as Impl<"products.search">,
  "stock.listLots": async () => (await import("@/server/actions/stock")).listLots as Impl<"stock.listLots">,
  "stock.listMovements": async () =>
    (await import("@/server/actions/stock")).listMovements as Impl<"stock.listMovements">,
  "stock.writeOffExpired": async () =>
    (await import("@/server/actions/stock")).writeOffExpired as Impl<"stock.writeOffExpired">,
  "stock.reverseMovement": async () =>
    (await import("@/server/actions/stock")).reverseMovement as Impl<"stock.reverseMovement">,
  "alerts.list": async () => (await import("@/server/actions/alerts")).listAlerts as Impl<"alerts.list">,
};

export const DATA_SOURCE: "mock" | "server" =
  process.env.NEXT_PUBLIC_DATA_SOURCE === "mock" ? "mock" : "server";

/** true quando a action está usando o mock (para exibir o selo "dados de demonstração"). */
export function isMocked(name: ActionName): boolean {
  return DATA_SOURCE === "mock" || !SERVER[name];
}

export async function callAction<K extends ActionName>(
  name: K,
  input?: unknown,
): Promise<ActionResult<ActionOutputs[K]>> {
  const loader = DATA_SOURCE === "server" ? (SERVER[name] as Loader<K> | undefined) : undefined;
  const impl: Impl<K> = loader ? await loader() : (MOCKS[name] as Impl<K>);
  return impl(input);
}
