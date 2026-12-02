import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Product, SngpcExportRow } from "@/lib/contracts";
import { ActionError, required, unwrap, type DbClient } from "../actions/run-action";
import { readPages } from "../read-pages";
import type { InventoryRow, MovementRow, SngpcPeriod, SngpcSettings } from "./types";

type PublicSchema = Database["public"];
type ExportRecord = Omit<SngpcExportRow, "created_by_name"> & { xml: string; created_by: string; updated_at: string };
type ExportInsert = Pick<ExportRecord, "kind" | "period_from" | "period_to" | "filename" | "xml" | "movements">;
type SngpcDatabase = {
  public: Omit<PublicSchema, "Tables" | "Views"> & {
    Tables: Omit<PublicSchema["Tables"], "settings"> & {
      settings: PublicSchema["Tables"]["settings"] & {
        Row: SngpcSettings;
        Update: Partial<SngpcSettings>;
      };
      sngpc_exports: { Row: ExportRecord; Insert: ExportInsert; Update: Partial<ExportRecord>; Relationships: [] };
    };
    Views: PublicSchema["Views"] & {
      v_sngpc_movements: { Row: { [K in keyof MovementRow]: MovementRow[K] }; Relationships: [] };
    };
  };
};

// A migração 0800 ainda não está representada nos tipos compartilhados.
export function sngpcClient(db: DbClient) {
  return db as unknown as SupabaseClient<SngpcDatabase>;
}

export type SngpcDb = ReturnType<typeof sngpcClient>;
export const settingsColumns = "pharmacy_cnpj,sngpc_transmitter_cpf,sngpc_document_codes";
export const exportColumns = "id,kind,period_from,period_to,status,filename,movements,notes,created_at";

export function loadSettings(db: SngpcDb) {
  return unwrap(db.from("settings").select(settingsColumns).eq("id", true).single()).then(required);
}

export function loadMovements(db: SngpcDb, period: SngpcPeriod) {
  const query = db.from("v_sngpc_movements").select("*").gte("occurred_on", period.from)
    .lte("occurred_on", period.to).order("movement_id");
  return readPages((from, to) => query.range(from, to));
}

export async function loadUsedDocumentTypes(db: SngpcDb) {
  const query = db.from("v_sngpc_movements").select("buyer_document_type")
    .eq("type", "sale").eq("classification", "controlled").is("reverses_movement_id", null)
    .not("buyer_document_type", "is", null).order("movement_id");
  const rows = await readPages((from, to) => query.range(from, to));
  return new Set(rows.flatMap(({ buyer_document_type }) => buyer_document_type ? [buyer_document_type] : []));
}

function dayEnd(date: string) {
  return `${date}T23:59:59.999999-03:00`;
}

export async function countGlp1Movements(db: SngpcDb, period: SngpcPeriod) {
  const response = await db.from("stock_movements").select("id,products!inner()", { count: "exact", head: true })
    .eq("products.classification", "glp1")
    .gte("occurred_at", `${period.from}T00:00:00-03:00`).lte("occurred_at", dayEnd(period.to));
  await unwrap(response);
  if (response.count === null) throw new ActionError("INTERNAL");
  return response.count;
}

type InventoryMovement = {
  lot_id: string;
  product_id: string;
  quantity: number;
  lots: { lot_number: string };
  products: Pick<Product, "name" | "classification" | "anvisa_registry" | "sngpc_unit">;
};

export async function loadInventory(db: SngpcDb, date: string): Promise<InventoryRow[]> {
  const query = db.from("stock_movements")
    .select("lot_id,product_id,quantity,lots!inner(lot_number),products!inner(name,classification,anvisa_registry,sngpc_unit)")
    .in("products.classification", ["controlled", "antimicrobial"]).lte("occurred_at", dayEnd(date)).order("id");
  const rows = await readPages((from, to) =>
    query.range(from, to).overrideTypes<InventoryMovement[], { merge: false }>(),
  );

  const lots = new Map<string, InventoryRow>();
  for (const { lot_id, product_id, quantity, products, lots: lot } of rows) {
    const current = lots.get(lot_id);
    if (current) current.balance += quantity;
    else lots.set(lot_id, {
      product_id, product_name: products.name, classification: products.classification,
      anvisa_registry: products.anvisa_registry, sngpc_unit: products.sngpc_unit ?? null,
      lot_number: lot.lot_number, balance: quantity,
    });
  }
  return [...lots.values()];
}

export function saveExport(db: SngpcDb, data: ExportInsert) {
  return unwrap(db.from("sngpc_exports").insert(data).select(exportColumns).single()).then(required);
}
