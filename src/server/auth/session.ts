import type { User } from "@supabase/supabase-js";
import type { SessionInfo } from "@/lib/contracts";
import type { DbClient } from "../actions/run-action";

export async function activeSession(db: DbClient, user: User): Promise<SessionInfo | null> {
  const { data: profile, error } = await db.from("profiles")
    .select("id,full_name,role,crf_number,crf_uf,active").eq("id", user.id).eq("active", true).maybeSingle();
  if (error) throw new Error("Falha ao consultar o perfil.");
  if (!profile?.active) return null;
  return { user_id: user.id, email: user.email ?? "", profile };
}
