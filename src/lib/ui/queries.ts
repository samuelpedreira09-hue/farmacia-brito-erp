"use client";

import type { QueryClient } from "@tanstack/react-query";
import { unwrapResult } from "./action-error";
import { callAction, type ActionName, type ActionOutputs } from "./api";

/**
 * Query options padrão para uma action de leitura: chave estável [grupo, action, input].
 * O grupo (1º segmento) permite invalidar tudo que depende de estoque após uma mutação.
 */
export function actionQuery<K extends ActionName>(name: K, input?: unknown) {
  const group = name.split(".")[0]!;
  return {
    queryKey: [group, name, input ?? null] as const,
    queryFn: async (): Promise<ActionOutputs[K]> => unwrapResult(await callAction(name, input)),
  };
}

/** Após movimentar estoque ou alterar produto: tudo que mostra saldo/validade fica desatualizado. */
export async function invalidateStockViews(client: QueryClient): Promise<void> {
  await Promise.all(
    ["stock", "products", "alerts", "dashboard"].map((group) => client.invalidateQueries({ queryKey: [group] })),
  );
}
