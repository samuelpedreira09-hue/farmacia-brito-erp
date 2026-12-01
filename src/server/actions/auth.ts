"use server";

import { fail, ok, signInInput, type ActionResult, type GetSessionOutput, type SessionInfo } from "@/lib/contracts";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { activeSession } from "../auth/session";

const invalidCredentials = "E-mail ou senha incorretos";

export async function signIn(input: unknown): Promise<ActionResult<SessionInfo>> {
  const parsed = signInInput.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", "Confira o e-mail e a senha.", Object.fromEntries(
      parsed.error.issues.filter((issue) => issue.path.length).map((issue) => [issue.path.join("."), [issue.message]]),
    ));
  }
  try {
    const db = await createSupabaseServerClient();
    const { data, error } = await db.auth.signInWithPassword(parsed.data);
    if (error || !data.user) return fail("UNAUTHENTICATED", invalidCredentials);
    const session = await activeSession(db, data.user).catch(async (error: unknown) => {
      await db.auth.signOut({ scope: "local" });
      throw error;
    });
    if (session) return ok(session);
    const { error: signOutError } = await db.auth.signOut({ scope: "local" });
    if (signOutError) return fail("INTERNAL", "Não foi possível iniciar a sessão.");
    return fail("UNAUTHENTICATED", invalidCredentials);
  } catch {
    return fail("INTERNAL", "Não foi possível iniciar a sessão.");
  }
}

export async function signOut(): Promise<ActionResult<null>> {
  try {
    const db = await createSupabaseServerClient();
    const { error } = await db.auth.signOut({ scope: "local" });
    if (!error) return ok(null);
  } catch {
    return fail("INTERNAL", "Não foi possível encerrar a sessão.");
  }
  return fail("INTERNAL", "Não foi possível encerrar a sessão.");
}

export async function getSession(): Promise<ActionResult<GetSessionOutput>> {
  try {
    const db = await createSupabaseServerClient();
    const { data, error } = await db.auth.getUser();
    return ok(error || !data.user ? null : await activeSession(db, data.user));
  } catch {
    return fail("INTERNAL", "Não foi possível verificar a sessão.");
  }
}
