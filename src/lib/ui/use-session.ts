"use client";

import { useQuery } from "@tanstack/react-query";
import { unwrapResult } from "./action-error";
import { callAction } from "./api";

export const SESSION_QUERY_KEY = ["auth", "session"] as const;

/** Sessão atual (auth.getSession). `data === null` = sem sessão. */
export function useSession() {
  return useQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: async () => unwrapResult(await callAction("auth.getSession")),
    staleTime: 5 * 60 * 1000,
  });
}
