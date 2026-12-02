import type { GetProductOutput } from "@/lib/contracts";
import { required, unwrap, type DbClient } from "../actions/run-action";
import { readPages } from "../read-pages";

export const productColumns = "id,ean,name,active_ingredient,manufacturer_id,presentation,anvisa_registry,ncm,classification,controlled_list,sngpc_unit,cost_price,sale_price,pmc,min_stock,location_aisle,location_shelf,active,created_at,updated_at";

export async function fetchProductDetail(db: DbClient, id: string): Promise<GetProductOutput> {
  const product = required(await unwrap(db.from("products").select(productColumns).eq("id", id).maybeSingle()));
  const [stock, lots, creationRows] = await Promise.all([
    unwrap(db.from("product_stock").select("*").eq("product_id", id).maybeSingle()),
    readPages((from, to) => db.from("v_lot_rows")
      .select("lot_id,product_id,lot_number,expires_on,balance,expiry_status,product_name,product_ean,classification,days_to_expiry,location")
      .eq("product_id", id).gt("balance", 0).order("lot_id").range(from, to)),
    readPages((from, to) => db.from("lots").select("id,created_at")
      .eq("product_id", id).order("created_at").order("id").range(from, to)),
  ]);
  const createdAt = new Map(creationRows.map((row) => [row.id, row.created_at]));
  lots.sort((a, b) => a.expires_on.localeCompare(b.expires_on) ||
    (createdAt.get(a.lot_id) ?? "").localeCompare(createdAt.get(b.lot_id) ?? "") ||
    a.lot_number.localeCompare(b.lot_number, "pt-BR") || a.lot_id.localeCompare(b.lot_id));
  return { product, stock: required(stock), lots };
}
