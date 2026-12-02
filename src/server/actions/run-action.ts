import { z } from "zod";
import { fail, ok, PG_ERROR_MAP, type ActionResult, type AppRole, type ErrorCode } from "@/lib/contracts";
import { createSupabaseServerClient } from "@/lib/supabase/server";

z.config(z.locales.pt());

export type DbClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;
export type DatabaseResponse<T> = { data: T; error: { code: string; message: string } | null };

const messages: Record<ErrorCode, string> = {
  VALIDATION: "Confira os dados informados.",
  UNAUTHENTICATED: "Entre na sua conta para continuar.",
  FORBIDDEN: "Seu perfil não tem permissão para esta operação.",
  RT_REQUIRED: "Esta operação exige o farmacêutico responsável técnico.",
  NOT_FOUND: "Registro não encontrado.",
  CONFLICT: "Já existe um registro para esta operação.",
  INSUFFICIENT_STOCK: "Saldo insuficiente para esta movimentação.",
  LOT_EXPIRED: "O lote está vencido e bloqueado para venda.",
  IMMUTABLE: "O registro é imutável.",
  BUSINESS_RULE: "A operação viola uma regra de estoque.",
  INTERNAL: "Não foi possível concluir a operação.",
};

export class ActionError extends Error {
  constructor(public readonly code: ErrorCode, message = messages[code]) {
    super(message);
  }
}

export function requireAdmin(role: AppRole) {
  if (role !== "admin") throw new ActionError("FORBIDDEN");
}

export function requireStockRole(role: AppRole) {
  if (role !== "admin" && role !== "pharmacist" && role !== "stock_keeper") {
    throw new ActionError("FORBIDDEN");
  }
}

export function requireCounterRole(role: AppRole) {
  if (role !== "admin" && role !== "pharmacist" && role !== "clerk") {
    throw new ActionError("FORBIDDEN");
  }
}

export async function unwrap<T>(request: DatabaseResponse<T> | PromiseLike<DatabaseResponse<T>>): Promise<T> {
  const { data, error } = await request;
  if (error) {
    const code = Object.hasOwn(PG_ERROR_MAP, error.code) ? PG_ERROR_MAP[error.code] : "INTERNAL";
    const message = /^P000[1-5]$/.test(error.code) ? error.message : undefined;
    throw new ActionError(code, message);
  }
  return data;
}

export function required<T>(value: T): NonNullable<T> {
  if (value == null) throw new ActionError("NOT_FOUND");
  return value;
}

export async function runAction<S extends z.ZodType, T>(
  schema: S,
  input: unknown,
  operation: (db: DbClient, data: z.output<S>, role: AppRole) => Promise<T>,
): Promise<ActionResult<T>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      if (issue.path.length) (fields[issue.path.join(".")] ??= []).push(issue.message);
    }
    return fail("VALIDATION", messages.VALIDATION, fields);
  }

  try {
    const db = await createSupabaseServerClient();
    const { data, error } = await db.auth.getUser();
    if (error || !data.user) throw new ActionError("UNAUTHENTICATED");
    const role = await unwrap(db.rpc("current_app_role"));
    if (!role) throw new ActionError("FORBIDDEN");
    return ok(await operation(db, parsed.data, role));
  } catch (error) {
    if (error instanceof ActionError) {
      if (error.code === "INTERNAL") console.error(error);
      return fail(error.code, error.message);
    }
    console.error(error);
    return fail("INTERNAL", messages.INTERNAL);
  }
}
