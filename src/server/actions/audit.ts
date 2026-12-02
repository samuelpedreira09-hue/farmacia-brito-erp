"use server";

import { listAuditInput, type ListAuditOutput } from "@/lib/contracts";
import { normalizeSearch } from "../normalize-search";
import { likePattern, readPage, stableSort } from "../page-query";
import { ActionError, requireAdmin, runAction } from "./run-action";

const columns = "id,table_name,record_id,action,changed_at,changed_by,changed_by_name,changed_fields,old_data,new_data";
const sortKeys = new Set(["id", "table_name", "record_id", "action", "changed_at", "changed_by", "changed_by_name"]);

export async function listAudit(input: unknown) {
  return runAction(listAuditInput, input, async (db, data, role): Promise<ListAuditOutput> => {
    requireAdmin(role);
    const query = db.from("v_audit_rows").select(columns, { count: "exact" });
    if (data.tables?.length) query.in("table_name", data.tables);
    if (data.actions?.length) query.in("action", data.actions);
    if (data.changed_by) query.eq("changed_by", data.changed_by);
    if (data.record_id) query.eq("record_id", data.record_id);
    if (data.from && data.to && data.from > data.to) {
      throw new ActionError("VALIDATION", "A data final deve ser igual ou posterior à inicial.");
    }
    if (data.from) query.gte("changed_at", `${data.from}T00:00:00-03:00`);
    if (data.to) query.lte("changed_at", `${data.to}T23:59:59.999999-03:00`);
    if (data.q) query.ilike("search_text", likePattern(normalizeSearch(data.q)));

    const sort = stableSort(data, sortKeys, [{ id: "changed_at", desc: true }], { id: "id", desc: true });
    for (const { id, desc } of sort) query.order(id, { ascending: !desc });
    return readPage(data, (from, to) => query.range(from, to));
  });
}
