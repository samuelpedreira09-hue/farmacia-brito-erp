import type { ListLotsInput, ListMovementsInput, LotRow, MovementRow, Page } from "@/lib/contracts";
import type { DbClient } from "../actions/run-action";
import { stableSort, likePattern, regexPattern, readPage } from "../page-query";

const lotColumns = "lot_id,product_id,lot_number,expires_on,balance,expiry_status,product_name,product_ean,classification,days_to_expiry,location";
const movementColumns = "id,lot_id,product_id,type,quantity,reason,user_id,occurred_at,sale_id,dispensation_id,nfe_import_id,inventory_count_id,transfer_group,reverses_movement_id,lot_number,product_name,user_name";
const lotSortKeys = new Set(lotColumns.split(","));
const movementSortKeys = new Set(movementColumns.split(","));

function omitViewColumns<T extends { search_text?: string; product_active?: boolean }>(row: T) {
  const output = { ...row };
  delete output.search_text;
  delete output.product_active;
  return output;
}

export async function listLotRows(db: DbClient, input: ListLotsInput): Promise<Page<LotRow>> {
  const query = db.from("v_lot_rows").select("*", { count: "exact" });
  if (input.product_id) query.eq("product_id", input.product_id);
  if (input.lot_id) query.eq("lot_id", input.lot_id);
  if (input.only_with_balance) query.gt("balance", 0);
  if (input.expiry_status?.length) query.in("expiry_status", input.expiry_status);
  if (input.q) {
    if (input.q.includes("*")) query.regexMatch("search_text", regexPattern(input.q));
    else query.ilike("search_text", likePattern(input.q.toLowerCase()));
  }

  const sort = stableSort(input, lotSortKeys, [{ id: "expires_on", desc: false }], { id: "lot_id", desc: false });
  for (const { id, desc } of sort) query.order(id, { ascending: !desc });
  const page = await readPage(input, (from, to) => query.range(from, to));
  return { ...page, rows: page.rows.map(omitViewColumns) };
}

export async function listMovementRows(db: DbClient, input: ListMovementsInput): Promise<Page<MovementRow>> {
  const query = db.from("v_movement_rows").select("*", { count: "exact" });
  if (input.product_id) query.eq("product_id", input.product_id);
  if (input.lot_id) query.eq("lot_id", input.lot_id);
  if (input.types?.length) query.in("type", input.types);
  if (input.from) query.gte("occurred_at", `${input.from}T00:00:00-03:00`);
  if (input.to) {
    const next = new Date(`${input.to}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    query.lt("occurred_at", `${next.toISOString().slice(0, 10)}T00:00:00-03:00`);
  }
  if (input.q) {
    if (input.q.includes("*")) query.regexMatch("search_text", regexPattern(input.q));
    else query.ilike("search_text", likePattern(input.q.toLowerCase()));
  }

  const sort = stableSort(input, movementSortKeys, [{ id: "occurred_at", desc: true }], { id: "id", desc: true });
  for (const { id, desc } of sort) query.order(id, { ascending: !desc });
  const page = await readPage(input, (from, to) => query.range(from, to));
  return { ...page, rows: page.rows.map(omitViewColumns) };
}
