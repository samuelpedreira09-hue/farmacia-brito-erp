import { z } from "zod";
import { fail, ok, PG_ERROR_MAP, type ActionResult, type ErrorCode } from "@/lib/contracts";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type DbClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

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

export async function unwrap<T>(request: PromiseLike<{ data: T; error: { code: string } | null }>): Promise<T> {
  const { data, error } = await request;
  if (error) throw new ActionError(PG_ERROR_MAP[error.code] ?? "INTERNAL");
  return data;
}

export function required<T>(value: T): NonNullable<T> {
  if (value == null) throw new ActionError("NOT_FOUND");
  return value;
}

export async function runAction<S extends z.ZodType, T>(
  schema: S,
  input: unknown,
  operation: (db: DbClient, data: z.output<S>, role: NonNullable<Awaited<ReturnType<typeof currentRole>>>) => Promise<T>,
): Promise<ActionResult<T>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const fields = Object.fromEntries(parsed.error.issues.filter((issue) => issue.path.length).map((issue) => [
      issue.path.join("."), [issue.code === "custom" ? issue.message : "Valor inválido."],
    ]));
    return fail("VALIDATION", messages.VALIDATION, fields);
  }

  try {
    const db = await createSupabaseServerClient();
    const { data, error } = await db.auth.getUser();
    if (error || !data.user) throw new ActionError("UNAUTHENTICATED");
    const role = await currentRole(db);
    if (!role) throw new ActionError("FORBIDDEN");
    return ok(await operation(db, parsed.data, role));
  } catch (error) {
    if (error instanceof ActionError) return fail(error.code, error.message);
    return fail("INTERNAL", messages.INTERNAL);
  }
}

function currentRole(db: DbClient) {
  return unwrap(db.rpc("current_app_role"));
}
