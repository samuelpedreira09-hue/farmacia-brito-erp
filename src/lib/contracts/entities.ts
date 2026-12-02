/**
 * Schemas Zod das entidades (linhas do banco). Espelham supabase/migrations.
 * Datas: `date` = "yyyy-MM-dd"; `timestamptz` = ISO 8601. Dinheiro: number em reais (numeric no banco).
 * Dono: Maestro. Ninguém mais altera.
 */
import { z } from "zod";
import {
  appRoleSchema,
  controlledListSchema,
  dispensationStatusSchema,
  expiryStatusSchema,
  movementTypeSchema,
  nfeImportStatusSchema,
  prescriberCouncilSchema,
  prescriptionKindSchema,
  medicationUsageSchema,
  sngpcUnitSchema,
  productClassSchema,
  saleStatusSchema,
} from "./enums";

const uuid = z.uuid();
const isoDate = z.iso.date();
const isoDateTime = z.iso.datetime({ offset: true });
const money = z.number().nonnegative();
const digits = (n: number) => z.string().regex(new RegExp(`^[0-9]{${n}}$`));
const ufSchema = z.string().regex(/^[A-Z]{2}$/, "UF inválida");

export const profileSchema = z.object({
  id: uuid,
  full_name: z.string().min(1),
  role: appRoleSchema,
  crf_number: z.string().nullable(),
  crf_uf: ufSchema.nullable(),
  /** Copiado do auth.users (ADR-022). */
  email: z.string().nullable().optional(),
  active: z.boolean(),
  created_at: isoDateTime,
  updated_at: isoDateTime,
});
export type Profile = z.infer<typeof profileSchema>;

export const settingsSchema = z.object({
  id: z.literal(true),
  expiry_critical_days: z.number().int().nonnegative(),
  expiry_warning_days: z.number().int().positive(),
  pharmacy_name: z.string(),
  pharmacy_cnpj: digits(14).nullable(),
  afe_number: z.string().nullable(),
  timezone: z.string(),
  updated_at: isoDateTime,
});
export type Settings = z.infer<typeof settingsSchema>;

export const manufacturerSchema = z.object({
  id: uuid,
  name: z.string().min(1),
  cnpj: digits(14).nullable(),
  created_at: isoDateTime,
});
export type Manufacturer = z.infer<typeof manufacturerSchema>;

export const supplierSchema = z.object({
  id: uuid,
  cnpj: digits(14),
  legal_name: z.string().min(1),
  trade_name: z.string().nullable(),
  state_registration: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  address: z.record(z.string(), z.unknown()).nullable(),
  active: z.boolean(),
  created_at: isoDateTime,
  updated_at: isoDateTime,
});
export type Supplier = z.infer<typeof supplierSchema>;

export const productSchema = z.object({
  id: uuid,
  ean: z.string().regex(/^[0-9]{8,14}$/).nullable(),
  name: z.string().min(1),
  active_ingredient: z.string().nullable(),
  manufacturer_id: uuid.nullable(),
  presentation: z.string().nullable(),
  anvisa_registry: z.string().regex(/^[0-9]{9,13}$/).nullable(),
  ncm: digits(8).nullable(),
  classification: productClassSchema,
  controlled_list: controlledListSchema.nullable(),
  cost_price: money,
  sale_price: money,
  pmc: money.nullable(),
  min_stock: z.number().int().nonnegative(),
  location_aisle: z.string().nullable(),
  location_shelf: z.string().nullable(),
  /** Unidade de escrituração no SNGPC (controlado/antimicrobiano; padrão caixa). ADR-020. */
  sngpc_unit: sngpcUnitSchema.nullable().optional(),
  active: z.boolean(),
  created_at: isoDateTime,
  updated_at: isoDateTime,
});
export type Product = z.infer<typeof productSchema>;

export const lotSchema = z.object({
  id: uuid,
  product_id: uuid,
  lot_number: z.string().min(1),
  manufactured_on: isoDate.nullable(),
  expires_on: isoDate,
  supplier_id: uuid.nullable(),
  nfe_import_id: uuid.nullable(),
  invoice_number: z.string().nullable(),
  invoice_date: isoDate.nullable().optional(),
  unit_cost: money.nullable(),
  created_by: uuid,
  created_at: isoDateTime,
});
export type Lot = z.infer<typeof lotSchema>;

export const stockMovementSchema = z.object({
  id: z.number().int(),
  lot_id: uuid,
  product_id: uuid,
  type: movementTypeSchema,
  quantity: z.number().int().refine((q) => q !== 0, "Quantidade não pode ser zero"),
  reason: z.string().min(1),
  user_id: uuid,
  occurred_at: isoDateTime,
  sale_id: uuid.nullable(),
  dispensation_id: uuid.nullable(),
  nfe_import_id: uuid.nullable(),
  inventory_count_id: uuid.nullable(),
  transfer_group: uuid.nullable(),
  reverses_movement_id: z.number().int().nullable(),
  /** Motivo oficial de perda (SNGPC st_TipoMotivoPerda 1..9); obrigatório em perda de controlado/antimicrobiano. */
  loss_reason_code: z.number().int().min(1).max(9).nullable().optional(),
});
export type StockMovement = z.infer<typeof stockMovementSchema>;

/** View public.lot_balances */
export const lotBalanceSchema = z.object({
  lot_id: uuid,
  product_id: uuid,
  lot_number: z.string(),
  expires_on: isoDate,
  balance: z.number().int(),
  expiry_status: expiryStatusSchema,
});
export type LotBalance = z.infer<typeof lotBalanceSchema>;

/** View public.product_stock */
export const productStockSchema = z.object({
  product_id: uuid,
  total_balance: z.number().int(),
  sellable_balance: z.number().int(),
  next_expiry: isoDate.nullable(),
  min_stock: z.number().int(),
  below_min: z.boolean(),
});
export type ProductStock = z.infer<typeof productStockSchema>;

export const saleSchema = z.object({
  id: uuid,
  status: saleStatusSchema,
  total_amount: money,
  sold_by: uuid,
  created_at: isoDateTime,
  completed_at: isoDateTime.nullable(),
  cancelled_at: isoDateTime.nullable(),
  cancel_reason: z.string().nullable(),
});
export type Sale = z.infer<typeof saleSchema>;

export const saleItemSchema = z.object({
  id: uuid,
  sale_id: uuid,
  product_id: uuid,
  quantity: z.number().int().positive(),
  unit_price: money,
  created_at: isoDateTime,
});
export type SaleItem = z.infer<typeof saleItemSchema>;

export const prescriptionSchema = z.object({
  id: uuid,
  kind: prescriptionKindSchema,
  prescriber_name: z.string().min(1),
  prescriber_council: prescriberCouncilSchema,
  prescriber_number: z.string().min(1),
  prescriber_uf: ufSchema,
  patient_name: z.string().min(1),
  patient_document: z.string().nullable(),
  patient_birth_date: isoDate.nullable(),
  patient_sex: z.enum(["F", "M"]).nullable(),
  patient_age: z.number().int().nullable().optional(),
  patient_age_unit: z.enum(["years", "months"]).nullable().optional(),
  usage: medicationUsageSchema.optional(),
  buyer_name: z.string().nullable(),
  buyer_document: z.string().nullable(),
  buyer_document_type: z.string().nullable().optional(),
  buyer_document_issuer: z.string().nullable().optional(),
  buyer_document_uf: z.string().nullable().optional(),
  prescribed_on: isoDate,
  notification_number: z.string().nullable(),
  is_electronic: z.boolean(),
  sncr_reference: z.string().nullable(),
  storage_path: z.string().nullable(),
  created_by: uuid,
  created_at: isoDateTime,
});
export type Prescription = z.infer<typeof prescriptionSchema>;

export const dispensationSchema = z.object({
  id: uuid,
  prescription_id: uuid,
  sale_id: uuid.nullable(),
  status: dispensationStatusSchema,
  created_by: uuid,
  created_at: isoDateTime,
  finalized_by: uuid.nullable(),
  finalized_at: isoDateTime.nullable(),
  sngpc_exported_at: isoDateTime.nullable(),
});
export type Dispensation = z.infer<typeof dispensationSchema>;

export const dispensationItemSchema = z.object({
  id: uuid,
  dispensation_id: uuid,
  product_id: uuid,
  lot_id: uuid,
  quantity: z.number().int().positive(),
  /** Só antimicrobiano (SNGPC usoProlongado); null nos demais. */
  prolonged_use: z.boolean().nullable().optional(),
});
export type DispensationItem = z.infer<typeof dispensationItemSchema>;

export const nfeImportSchema = z.object({
  id: uuid,
  access_key: digits(44),
  number: z.string(),
  series: z.string(),
  issued_at: isoDateTime,
  supplier_cnpj: digits(14),
  supplier_id: uuid.nullable(),
  total_amount: money,
  xml_storage_path: z.string().nullable(),
  parsed: z.unknown(),
  status: nfeImportStatusSchema,
  created_by: uuid,
  created_at: isoDateTime,
  confirmed_by: uuid.nullable(),
  confirmed_at: isoDateTime.nullable(),
});
export type NfeImport = z.infer<typeof nfeImportSchema>;

export const nfeImportItemSchema = z.object({
  id: uuid,
  nfe_import_id: uuid,
  item_number: z.number().int().positive(),
  supplier_code: z.string().nullable(),
  description: z.string(),
  ean: z.string().nullable(),
  ncm: z.string().nullable(),
  quantity: z.number().int().positive(),
  unit_cost: money,
  lot_number: z.string().nullable(),
  manufactured_on: isoDate.nullable(),
  expires_on: isoDate.nullable(),
  anvisa_registry: z.string().nullable(),
  pmc: money.nullable(),
  matched_product_id: uuid.nullable(),
  /** Unidades por embalagem comercial (ADR-018): entrada = quantity × units_per_package. */
  units_per_package: z.number().int().min(1).max(10_000),
});
export type NfeImportItem = z.infer<typeof nfeImportItemSchema>;

export const auditLogSchema = z.object({
  id: z.number().int(),
  table_name: z.string(),
  record_id: z.string(),
  action: z.enum(["INSERT", "UPDATE", "DELETE"]),
  old_data: z.record(z.string(), z.unknown()).nullable(),
  new_data: z.record(z.string(), z.unknown()).nullable(),
  changed_by: uuid.nullable(),
  changed_at: isoDateTime,
});
export type AuditLog = z.infer<typeof auditLogSchema>;
