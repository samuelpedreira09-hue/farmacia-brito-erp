/**
 * Tipo `Database` para o client Supabase tipado.
 * PROVISÓRIO: derivado dos schemas Zod enquanto não há projeto Supabase/Docker.
 * Quando o projeto existir, o Maestro substitui por `supabase gen types typescript` (mesmo nome de export).
 * Dono: Maestro.
 */
import type {
  AuditLog,
  Dispensation,
  DispensationItem,
  Lot,
  LotBalance,
  Manufacturer,
  NfeImport,
  NfeImportItem,
  Prescription,
  Product,
  ProductStock,
  Profile,
  Sale,
  SaleItem,
  Settings,
  StockMovement,
  Supplier,
} from "./entities";
import type { DashboardSummary, LotRow, MovementRow } from "./api";
import type { ProductRow } from "./api-f2";
import type { AbcRow, AuditRow, DispensationRow, LossRow, PurchaseSuggestionRow, TurnoverRow, UserRow } from "./api-f3";
import type {
  AppRole,
  ControlledList,
  DispensationStatus,
  MovementType,
  NfeImportStatus,
  PrescriberCouncil,
  PrescriptionKind,
  ProductClass,
  SaleStatus,
} from "./enums";

/** Converte interface em tipo objeto simples (interfaces não satisfazem Record<string, unknown> do supabase-js). */
type Plain<T> = { [K in keyof T]: T[K] };

type Generated = "id" | "created_at" | "updated_at";
type Table<Row, Defaults extends keyof Row = never> = {
  Row: Row;
  Insert: Omit<Row, Extract<keyof Row, Generated> | Defaults> &
    Partial<Pick<Row, Extract<keyof Row, Generated> | Defaults>>;
  Update: Partial<Row>;
  Relationships: [];
};

export interface Database {
  public: {
    Tables: {
      profiles: Table<Profile, "active" | "role" | "crf_number" | "crf_uf">;
      settings: Table<Settings, "expiry_critical_days" | "expiry_warning_days" | "pharmacy_name" | "pharmacy_cnpj" | "afe_number" | "timezone">;
      manufacturers: Table<Manufacturer, "cnpj">;
      suppliers: Table<Supplier, "trade_name" | "state_registration" | "phone" | "email" | "address" | "active">;
      products: Table<
        /** search_name / search_ingredient: colunas GERADAS (search_normalize); nunca enviar no insert/update. */
        Product & { search_name: string; search_ingredient: string },
        | "ean" | "active_ingredient" | "manufacturer_id" | "presentation" | "anvisa_registry" | "ncm"
        | "classification" | "controlled_list" | "cost_price" | "sale_price" | "pmc" | "min_stock"
        | "location_aisle" | "location_shelf" | "active" | "search_name" | "search_ingredient"
      >;
      lots: Table<Lot, "manufactured_on" | "supplier_id" | "nfe_import_id" | "invoice_number" | "unit_cost" | "created_by">;
      stock_movements: Table<
        StockMovement,
        | "user_id" | "occurred_at" | "sale_id" | "dispensation_id" | "nfe_import_id"
        | "inventory_count_id" | "transfer_group" | "reverses_movement_id"
      >;
      sales: Table<Sale, "status" | "total_amount" | "sold_by" | "completed_at" | "cancelled_at" | "cancel_reason">;
      sale_items: Table<SaleItem>;
      prescriptions: Table<
        Prescription,
        | "patient_document" | "patient_birth_date" | "patient_sex" | "buyer_name" | "buyer_document"
        | "notification_number" | "is_electronic" | "sncr_reference" | "storage_path" | "created_by"
      >;
      dispensations: Table<Dispensation, "sale_id" | "status" | "created_by" | "finalized_by" | "finalized_at" | "sngpc_exported_at">;
      dispensation_items: Table<DispensationItem>;
      nfe_imports: Table<NfeImport, "supplier_id" | "total_amount" | "xml_storage_path" | "status" | "created_by" | "confirmed_by" | "confirmed_at">;
      nfe_import_items: Table<NfeImportItem, "supplier_code" | "ean" | "ncm" | "lot_number" | "manufactured_on" | "expires_on" | "anvisa_registry" | "pmc" | "matched_product_id">;
      audit_log: Table<AuditLog>;
      inventory_counts: Table<
        {
          id: string;
          description: string;
          status: "open" | "closed" | "cancelled";
          started_by: string;
          started_at: string;
          closed_by: string | null;
          closed_at: string | null;
        },
        "status" | "started_by" | "started_at" | "closed_by" | "closed_at"
      >;
      inventory_count_items: Table<
        {
          id: string;
          count_id: string;
          lot_id: string;
          product_id: string;
          counted: number;
          counted_by: string;
          counted_at: string;
        },
        "counted_by" | "counted_at"
      >;
    };
    Views: {
      lot_balances: { Row: LotBalance; Relationships: [] };
      product_stock: { Row: ProductStock; Relationships: [] };
      /** Lotes & Validade paginável: LotRow + product_active + search_text (minúsculo, sem acento-normalização). */
      v_lot_rows: { Row: Plain<LotRow> & { product_active: boolean; search_text: string }; Relationships: [] };
      /** Extrato paginável: MovementRow + search_text. */
      v_movement_rows: { Row: Plain<MovementRow> & { search_text: string }; Relationships: [] };
      /** Cadastro paginável: ProductRow + manufacturer_id + search_text (search_normalize). */
      v_product_rows: { Row: Plain<ProductRow> & { manufacturer_id: string | null; search_text: string }; Relationships: [] };
      /** Fila/histórico de dispensações (sem CPF). */
      v_dispensation_rows: { Row: Plain<DispensationRow> & { pending_first: boolean; search_text: string }; Relationships: [] };
      /** Auditoria legível (só admin, RLS). */
      v_audit_rows: { Row: Plain<AuditRow> & { search_text: string }; Relationships: [] };
      /** Usuários (só admin edita; RLS de profiles). */
      v_user_rows: { Row: Plain<UserRow> & { search_text: string }; Relationships: [] };
    };
    Functions: {
      register_movements: { Args: { p_movements: unknown }; Returns: StockMovement[] };
      register_entry: {
        Args: {
          p_product_id: string;
          p_lot_number: string;
          p_expires_on: string;
          p_quantity: number;
          p_reason: string;
          p_manufactured_on?: string | null;
          p_unit_cost?: number | null;
          p_supplier_id?: string | null;
          p_invoice_number?: string | null;
          p_nfe_import_id?: string | null;
          p_invoice_date?: string | null;
        };
        Returns: { lot: Lot; movement: StockMovement; lot_created: boolean };
      };
      expiry_status: { Args: { p_expires_on: string; p_today?: string }; Returns: string };
      app_today: { Args: Record<string, never>; Returns: string };
      current_app_role: { Args: Record<string, never>; Returns: AppRole | null };
      register_sale: {
        Args: { p_lines: unknown };
        Returns: { sale: Plain<Sale>; items: Plain<SaleItem>[]; movements: Plain<StockMovement>[] };
      };
      confirm_nfe_import: {
        Args: { p_import_id: string; p_items: unknown };
        Returns: {
          import: Plain<NfeImport>;
          entries: { lot: Plain<Lot>; movement: Plain<StockMovement>; lot_created: boolean }[];
          created_product_ids: string[];
        };
      };
      record_inventory_count: {
        Args: { p_count_id: string; p_lot_id: string; p_counted: number };
        Returns: Database["public"]["Tables"]["inventory_count_items"]["Row"];
      };
      close_inventory: { Args: { p_count_id: string }; Returns: StockMovement[] };
      create_nfe_draft: {
        Args: { p_import: unknown; p_items: unknown };
        Returns: { import: Plain<NfeImport>; items: Plain<NfeImportItem>[] };
      };
      cancel_sale: {
        Args: { p_sale_id: string; p_reason: string };
        Returns: { sale: Plain<Sale>; reversals: Plain<StockMovement>[] };
      };
      create_dispensation: {
        Args: { p_prescription: unknown; p_lines: unknown };
        Returns: { prescription: Plain<Prescription>; dispensation: Plain<Dispensation>; items: Plain<DispensationItem>[] };
      };
      finalize_dispensation: {
        Args: { p_dispensation_id: string };
        Returns: { dispensation: Plain<Dispensation>; sale: Plain<Sale>; movements: Plain<StockMovement>[] };
      };
      cancel_dispensation: { Args: { p_dispensation_id: string }; Returns: Plain<Dispensation> };
      report_abc: { Args: { p_from: string; p_to: string }; Returns: Plain<AbcRow>[] };
      report_turnover: { Args: { p_from: string; p_to: string }; Returns: Plain<TurnoverRow>[] };
      report_losses: { Args: { p_from: string; p_to: string }; Returns: Plain<LossRow>[] };
      report_purchase_suggestion: { Args: { p_cover_days?: number; p_history_days?: number }; Returns: Plain<PurchaseSuggestionRow>[] };
      dashboard_summary: { Args: { p_today?: string }; Returns: Plain<DashboardSummary> };
    };
    Enums: {
      app_role: AppRole;
      product_class: ProductClass;
      controlled_list: ControlledList;
      movement_type: MovementType;
      prescriber_council: PrescriberCouncil;
      prescription_kind: PrescriptionKind;
      dispensation_status: DispensationStatus;
      sale_status: SaleStatus;
      nfe_import_status: NfeImportStatus;
      inventory_status: "open" | "closed" | "cancelled";
    };
    CompositeTypes: Record<string, never>;
  };
}
