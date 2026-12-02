import type {
  BuyerDocumentType, MedicationUsage, MovementType, PrescriptionKind, Product, SngpcUnit,
} from "@/lib/contracts";

export type SngpcSettings = {
  pharmacy_cnpj: string | null;
  sngpc_transmitter_cpf: string | null;
  sngpc_document_codes: Partial<Record<BuyerDocumentType, string>>;
};

export interface ProductLot {
  product_id: string;
  product_name: string;
  anvisa_registry: string | null;
  classification: Product["classification"];
  sngpc_unit: SngpcUnit | null;
  lot_number: string;
}

export interface InventoryRow extends ProductLot {
  balance: number;
}

export interface MovementRow extends ProductLot {
  movement_id: number;
  occurred_on: string;
  type: MovementType;
  quantity: number;
  reverses_movement_id: number | null;
  loss_reason_code: number | null;
  invoice_number: string | null;
  invoice_issued_on: string | null;
  supplier_cnpj: string | null;
  dispensation_id: string | null;
  prolonged_use: boolean | null;
  prescription_kind: PrescriptionKind | null;
  notification_number: string | null;
  prescribed_on: string | null;
  usage: MedicationUsage | null;
  prescriber_name: string | null;
  prescriber_council: string | null;
  prescriber_number: string | null;
  prescriber_uf: string | null;
  patient_name: string | null;
  patient_age: number | null;
  patient_age_unit: "years" | "months" | null;
  patient_sex: "M" | "F" | null;
  buyer_name: string | null;
  buyer_document: string | null;
  buyer_document_type: BuyerDocumentType | null;
  buyer_document_issuer: string | null;
  buyer_document_uf: string | null;
}

export interface SngpcPeriod {
  from: string;
  to: string;
}

export interface BuiltSngpc {
  xml: string;
  warnings: string[];
  count: number;
}
