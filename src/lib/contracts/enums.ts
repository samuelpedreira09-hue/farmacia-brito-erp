/**
 * Enums do domínio — espelham os tipos do Postgres (supabase/migrations).
 * Dono: Maestro. Ninguém mais altera.
 */
import { z } from "zod";

export const appRoleSchema = z.enum(["admin", "pharmacist", "clerk", "stock_keeper"]);
export type AppRole = z.infer<typeof appRoleSchema>;
export const APP_ROLE_LABEL: Record<AppRole, string> = {
  admin: "Administrador/Gerente",
  pharmacist: "Farmacêutico RT",
  clerk: "Balconista",
  stock_keeper: "Estoquista",
};

export const productClassSchema = z.enum(["free", "red_label", "controlled", "antimicrobial", "glp1"]);
export type ProductClass = z.infer<typeof productClassSchema>;
export const PRODUCT_CLASS_LABEL: Record<ProductClass, string> = {
  free: "Livre",
  red_label: "Tarja vermelha",
  controlled: "Controlado (344/98)",
  antimicrobial: "Antimicrobiano",
  glp1: "GLP-1",
};

export const controlledListSchema = z.enum(["A1", "A2", "A3", "B1", "B2", "C1", "C2", "C3", "C4", "C5", "D1", "D2"]);
export type ControlledList = z.infer<typeof controlledListSchema>;

export const movementTypeSchema = z.enum([
  "entry",
  "sale",
  "return",
  "adjustment",
  "loss",
  "expiry",
  "transfer",
  "inventory",
]);
export type MovementType = z.infer<typeof movementTypeSchema>;
export const MOVEMENT_TYPE_LABEL: Record<MovementType, string> = {
  entry: "Entrada",
  sale: "Venda",
  return: "Devolução",
  adjustment: "Ajuste",
  loss: "Perda/avaria",
  expiry: "Vencimento",
  transfer: "Transferência",
  inventory: "Inventário",
};
/** Sinal obrigatório da quantidade por tipo (null = qualquer sinal). Estorno inverte. */
export const MOVEMENT_SIGN: Record<MovementType, 1 | -1 | null> = {
  entry: 1,
  return: 1,
  sale: -1,
  loss: -1,
  expiry: -1,
  adjustment: null,
  transfer: null,
  inventory: null,
};

export const prescriberCouncilSchema = z.enum(["CRM", "CRO", "CRMV", "COREN", "CRF", "RMS"]);
export type PrescriberCouncil = z.infer<typeof prescriberCouncilSchema>;

export const prescriptionKindSchema = z.enum([
  "notification_a",
  "notification_b",
  "notification_special",
  "special_control",
  "antimicrobial",
  "common",
]);
export type PrescriptionKind = z.infer<typeof prescriptionKindSchema>;

export const dispensationStatusSchema = z.enum(["pending", "finalized", "cancelled"]);
export type DispensationStatus = z.infer<typeof dispensationStatusSchema>;

export const saleStatusSchema = z.enum(["open", "completed", "cancelled"]);
export type SaleStatus = z.infer<typeof saleStatusSchema>;

export const nfeImportStatusSchema = z.enum(["draft", "confirmed", "cancelled"]);
export type NfeImportStatus = z.infer<typeof nfeImportStatusSchema>;

export const expiryStatusSchema = z.enum(["expired", "critical", "warning", "ok"]);
export type ExpiryStatus = z.infer<typeof expiryStatusSchema>;
export const EXPIRY_STATUS_LABEL: Record<ExpiryStatus, string> = {
  expired: "Vencido",
  critical: "Crítico",
  warning: "Atenção",
  ok: "OK",
};

// ---------- SNGPC (ADR-020) ----------
export const sngpcUnitSchema = z.enum(["box", "bottle"]); // 1 Caixas · 2 Frascos
export type SngpcUnit = z.infer<typeof sngpcUnitSchema>;
export const SNGPC_UNIT_LABEL: Record<SngpcUnit, string> = { box: "Caixa", bottle: "Frasco" };

export const medicationUsageSchema = z.enum(["human", "veterinary"]);
export type MedicationUsage = z.infer<typeof medicationUsageSchema>;

/** st_TipoMotivoPerda do SNGPC. */
export const LOSS_REASON_LABEL: Record<number, string> = {
  1: "Furto/Roubo",
  2: "Avaria",
  3: "Vencimento",
  4: "Apreensão/Recolhimento pela Vigilância Sanitária (Visa)",
  5: "Perda no processo",
  6: "Coleta para controle de qualidade",
  7: "Perda por exclusão da Portaria 344",
  8: "Por desvio de qualidade",
  9: "Recolhimento do fabricante",
};
export const lossReasonCodeSchema = z.number().int().min(1).max(9);

/** Tipo do documento do comprador (SNGPC st_TipoDocumento é mapeado na exportação; XSD oficial pendente). */
export const buyerDocumentTypeSchema = z.enum(["rg", "cpf", "cnh", "passport", "professional_id", "other"]);
export type BuyerDocumentType = z.infer<typeof buyerDocumentTypeSchema>;
export const BUYER_DOCUMENT_TYPE_LABEL: Record<BuyerDocumentType, string> = {
  rg: "RG (carteira de identidade)",
  cpf: "CPF",
  cnh: "CNH",
  passport: "Passaporte",
  professional_id: "Carteira de registro profissional",
  other: "Outro",
};
