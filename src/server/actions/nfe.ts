"use server";

import { cancelNfeInput, confirmNfeInput, getNfeImportInput, listNfeInput, uploadNfeInput } from "@/lib/contracts";
import { NfeParseError, parseNfe } from "../nfe/parse";
import { buildNfeDraft, candidateProducts, fetchNfeDraft, fetchNfePage } from "../nfe/repository";
import { ActionError, required, requireStockRole, runAction, unwrap } from "./run-action";

export async function uploadNfe(input: unknown) {
  return runAction(uploadNfeInput, input, async (db, { xml }, role) => {
    requireStockRole(role);
    let parsed: ReturnType<typeof parseNfe>;
    try {
      parsed = parseNfe(xml);
    } catch (error) {
      if (error instanceof NfeParseError) throw new ActionError("VALIDATION", error.message);
      throw error;
    }
    const products = await candidateProducts(db, parsed.items.map((item) => ({ ...item, matched_product_id: null })));
    const { data, error } = await db.rpc("create_nfe_draft", {
      p_import: parsed.header,
      p_items: parsed.items,
    });
    if (error?.code === "23505") throw new ActionError("CONFLICT", "Esta NF-e já foi importada");
    const draft = required(await unwrap({ data, error }));
    return buildNfeDraft(draft.import, draft.items, products);
  });
}

export async function getNfeImport(input: unknown) {
  return runAction(getNfeImportInput, input, (db, { id }, role) => {
    requireStockRole(role);
    return fetchNfeDraft(db, id);
  });
}

export async function confirmNfe(input: unknown) {
  return runAction(confirmNfeInput, input, async (db, data, role) => {
    requireStockRole(role);
    return required(await unwrap(db.rpc("confirm_nfe_import", { p_import_id: data.import_id, p_items: data.items })));
  });
}

export async function cancelNfe(input: unknown) {
  return runAction(cancelNfeInput, input, async (db, { id }, role) => {
    requireStockRole(role);
    const note = await unwrap(db.from("nfe_imports").update({ status: "cancelled" })
      .eq("id", id).eq("status", "draft").select("*").maybeSingle());
    if (note) return note;
    const current = required(await unwrap(db.from("nfe_imports").select("status").eq("id", id).maybeSingle()));
    if (current.status !== "draft") throw new ActionError("BUSINESS_RULE", "Só é possível cancelar uma NF-e em rascunho.");
    throw new ActionError("FORBIDDEN");
  });
}

export async function listNfeImports(input: unknown) {
  return runAction(listNfeInput, input, (db, data, role) => {
    requireStockRole(role);
    return fetchNfePage(db, data);
  });
}
