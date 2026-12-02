import type { z } from "zod";
import type { DispensationRow, ListDispensationsOutput, listDispensationsInput } from "@/lib/contracts";
import type { DbClient } from "../actions/run-action";
import { normalizeSearch } from "../normalize-search";
import { likePattern, readPage, regexPattern, stableSort } from "../page-query";

type ListDispensationsInput = z.infer<typeof listDispensationsInput>;

const columns = "id,status,created_at,created_by_name,finalized_at,finalized_by_name,patient_name,prescriber,prescription_kind,items";
const sortKeys = new Set(columns.split(",").filter((column) => column !== "items"));

export async function fetchDispensationPage(db: DbClient, input: ListDispensationsInput): Promise<ListDispensationsOutput> {
  const query = db.from("v_dispensation_rows").select(columns, { count: "exact" })
    .order("pending_first", { ascending: false });
  if (input.status?.length) query.in("status", input.status);
  if (input.q) {
    const term = normalizeSearch(input.q);
    if (term.includes("*")) query.regexMatch("search_text", regexPattern(term));
    else query.ilike("search_text", likePattern(term));
  }
  for (const { id, desc } of stableSort(input, sortKeys, [{ id: "created_at", desc: true }], { id: "id", desc: false })) {
    query.order(id, { ascending: !desc });
  }
  return readPage<DispensationRow>(input, (from, to) => query.range(from, to));
}
