"use server";

import {
  inviteUserInput, listUsersInput, updateUserInput, type ListUsersOutput, type UserMutationOutput,
} from "@/lib/contracts";
import { normalizeSearch } from "../normalize-search";
import { likePattern, readPage, stableSort } from "../page-query";
import { createSupabaseAdminClient } from "../supabase-admin";
import { ActionError, requireAdmin, required, runAction, unwrap } from "./run-action";

const columns = "id,full_name,email,role,active,crf_number,crf_uf,created_at,updated_at";
const sortKeys = new Set(columns.split(","));

export async function listUsers(input: unknown) {
  return runAction(listUsersInput, input, async (db, data, role): Promise<ListUsersOutput> => {
    requireAdmin(role);
    const query = db.from("v_user_rows").select(columns, { count: "exact" });
    if (data.roles?.length) query.in("role", data.roles);
    if (data.active !== undefined) query.eq("active", data.active);
    if (data.q) query.ilike("search_text", likePattern(normalizeSearch(data.q)));

    const sort = stableSort(data, sortKeys, [{ id: "full_name", desc: false }], { id: "id", desc: false });
    for (const { id, desc } of sort) query.order(id, { ascending: !desc });
    return readPage(data, (from, to) => query.range(from, to));
  });
}

export async function updateUser(input: unknown) {
  return runAction(updateUserInput, input, async (db, { id, ...patch }, role): Promise<UserMutationOutput> => {
    requireAdmin(role);
    if (patch.crf_uf) patch.crf_uf = patch.crf_uf.toUpperCase();
    const profiles = db.from("profiles");
    const query = Object.values(patch).some((value) => value !== undefined)
      ? profiles.update(patch).eq("id", id).select(columns)
      : profiles.select(columns).eq("id", id);
    const row = required(await unwrap(query.maybeSingle()));
    return { ...row, email: row.email ?? null };
  });
}

export async function inviteUser(input: unknown) {
  return runAction(inviteUserInput, input, async (db, { email, full_name, role, crf_number, crf_uf }, actorRole): Promise<UserMutationOutput> => {
    requireAdmin(actorRole);
    const admin = createSupabaseAdminClient();
    if (!admin) {
      throw new ActionError("INTERNAL", "Convite indisponível: configure a chave secreta do Supabase no servidor.");
    }
    // O Auth pode devolver uma conta não confirmada já existente sem alterar seus metadados.
    const attemptId = crypto.randomUUID();
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { erp_invite_attempt: attemptId },
    });
    if (error?.code === "email_exists" || error?.code === "user_already_exists") {
      throw new ActionError("CONFLICT", "Já existe um usuário com este e-mail.");
    }
    if (error || !data.user) throw new ActionError("INTERNAL", "Não foi possível enviar o convite.");
    if (data.user.user_metadata.erp_invite_attempt !== attemptId) {
      throw new ActionError("CONFLICT", "Já existe um usuário com este e-mail.");
    }

    const id = data.user.id;
    try {
      const row = required(await unwrap(db.from("profiles").insert({
        id, email, full_name, role, crf_number, crf_uf: crf_uf?.toUpperCase(),
      }).select(columns).single()));
      return { ...row, email: row.email ?? null };
    } catch (profileError) {
      try {
        const rollback = await admin.auth.admin.deleteUser(id);
        if (rollback.error) throw rollback.error;
      } catch {
        console.error("Falha ao desfazer convite no Supabase Auth.", { userId: id });
        throw new ActionError("INTERNAL", "Não foi possível concluir nem desfazer o convite. Contate o suporte.");
      }
      throw profileError;
    }
  });
}
