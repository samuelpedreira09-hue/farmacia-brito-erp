"use client";

import { useCallback, useRef } from "react";

/**
 * Guard SÍNCRONO contra disparo duplo (F9 repetido, duplo clique) antes do re-render que
 * desabilita o botão. `run(fn)` ignora a chamada enquanto a anterior não terminou.
 * Retorna undefined quando ignorou; erros de `fn` são engolidos (a tela lê o estado da mutation).
 */
export function useSingleFlight() {
  const inFlight = useRef(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (inFlight.current) return undefined;
    inFlight.current = true;
    try {
      return await fn();
    } catch {
      return undefined;
    } finally {
      inFlight.current = false;
    }
  }, []);
  const isInFlight = useCallback(() => inFlight.current, []);
  return { run, isInFlight };
}
