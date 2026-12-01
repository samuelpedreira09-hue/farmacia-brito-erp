import type { ActionResult, AppError } from "@/lib/contracts";

/** Erro lançado no queryFn quando a action devolve `{ ok: false }`; preserva o AppError (pt-BR). */
export class ActionError extends Error {
  readonly appError: AppError;

  constructor(appError: AppError) {
    super(appError.message);
    this.name = "ActionError";
    this.appError = appError;
  }
}

/** Desembrulha um ActionResult para uso em queryFn: devolve `data` ou lança ActionError. */
export function unwrapResult<T>(result: ActionResult<T>): T {
  if (!result.ok) throw new ActionError(result.error);
  return result.data;
}

export const GENERIC_ERROR_MESSAGE =
  "Não foi possível carregar os dados. Verifique a conexão e tente novamente.";

/** Mensagem pt-BR para exibir ao usuário a partir de qualquer erro de query. */
export function errorMessage(error: unknown, fallback = GENERIC_ERROR_MESSAGE): string {
  return error instanceof ActionError ? error.message : fallback;
}
