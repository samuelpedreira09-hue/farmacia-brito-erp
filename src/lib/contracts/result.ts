/**
 * Formato único de resposta de server actions e route handlers.
 * Mensagens sempre em pt-BR, prontas para exibir ao usuário.
 * Dono: Maestro.
 */
import { z } from "zod";

export const errorCodeSchema = z.enum([
  "VALIDATION",          // input inválido (Zod)
  "UNAUTHENTICATED",
  "FORBIDDEN",           // RLS / papel sem permissão
  "RT_REQUIRED",         // exige farmacêutico RT (SQLSTATE P0003)
  "NOT_FOUND",
  "CONFLICT",            // unique violation (ex.: lote duplicado, NF já importada)
  "INSUFFICIENT_STOCK",  // saldo ficaria negativo (P0004)
  "LOT_EXPIRED",         // lote vencido bloqueado para venda (P0002)
  "IMMUTABLE",           // tentativa de alterar movimentação/auditoria (P0005)
  "BUSINESS_RULE",       // outra regra de negócio (P0001)
  "INTERNAL",
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

/** Mapa SQLSTATE do Postgres → ErrorCode (usado pelo T2 ao traduzir erros do Supabase). */
export const PG_ERROR_MAP: Record<string, ErrorCode> = {
  P0001: "BUSINESS_RULE",
  P0002: "LOT_EXPIRED",
  P0003: "RT_REQUIRED",
  P0004: "INSUFFICIENT_STOCK",
  P0005: "IMMUTABLE",
  "42501": "FORBIDDEN",
  "23505": "CONFLICT",
  "23503": "NOT_FOUND",
  "23514": "VALIDATION",
};

export interface AppError {
  code: ErrorCode;
  message: string;                       // pt-BR
  fieldErrors?: Record<string, string[]>; // para React Hook Form
}

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: AppError };

export const ok = <T>(data: T): ActionResult<T> => ({ ok: true, data });
export const fail = (code: ErrorCode, message: string, fieldErrors?: Record<string, string[]>): ActionResult<never> => ({
  ok: false,
  error: { code, message, ...(fieldErrors ? { fieldErrors } : {}) },
});

// ---------- paginação no servidor (TanStack Table) ----------
export const sortSchema = z.array(z.object({ id: z.string(), desc: z.boolean() })).default([]);

export const pageQuerySchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(10).max(200).default(50),
  sort: sortSchema,
  q: z.string().trim().max(100).optional(),
});
export type PageQuery = z.infer<typeof pageQuerySchema>;

export interface Page<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}
