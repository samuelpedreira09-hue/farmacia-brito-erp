/**
 * Checagem em tempo de compilação: todo Row de tabela/view precisa satisfazer Record<string, unknown>,
 * senão o supabase-js infere o schema inteiro como `never` (ver ADR-010 / correção pedida pelo T2).
 * Se este arquivo falhar no typecheck, use Plain<...> ou `type` em vez de `interface`.
 */
import type { Database } from "./database.types";

type S = Database["public"];
type AllRecords<T> = { [K in keyof T]: T[K] extends { Row: Record<string, unknown> } ? true : false };
type AllTrue<T> = T[keyof T] extends true ? true : false;

export type TablesAreRecords = AllTrue<AllRecords<S["Tables"]>>;
export type ViewsAreRecords = AllTrue<AllRecords<S["Views"]>>;

export const tablesAreRecords: TablesAreRecords = true;
export const viewsAreRecords: ViewsAreRecords = true;
