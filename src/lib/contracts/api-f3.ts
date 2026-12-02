/**
 * Contratos da F3 — Controlados (receita + dispensação). Regras no banco: migração 20261203000100 (ADR-019).
 * Toda action retorna ActionResult<Output>. Dono: Maestro.
 */
import { z } from "zod";
import { buyerDocumentTypeSchema, medicationUsageSchema, prescriberCouncilSchema, prescriptionKindSchema } from "./enums";
import type { Dispensation, DispensationItem, Prescription, Sale, StockMovement } from "./entities";
import { pageQuerySchema, type Page } from "./result";

const uuid = z.uuid();
const isoDate = z.iso.date();
const digits = (msg: string) => z.string().trim().regex(/^[0-9]{11}$/, msg);

export const prescriptionInputSchema = z.object({
  kind: prescriptionKindSchema,
  prescriber_name: z.string().trim().min(3, "Informe o nome do prescritor"),
  prescriber_council: prescriberCouncilSchema,
  prescriber_number: z.string().trim().regex(/^[0-9]{3,8}$/, "Número do conselho inválido"),
  prescriber_uf: z.string().trim().regex(/^[A-Za-z]{2}$/, "UF inválida"),
  patient_name: z.string().trim().min(3, "Informe o nome do paciente"),
  /** CPF (só dígitos). Obrigatório para listas A e B (o banco também exige). */
  patient_document: digits("CPF deve ter 11 dígitos").optional(),
  patient_birth_date: isoDate.optional(),
  patient_sex: z.enum(["F", "M"]).optional(),
  /** Idade do paciente: obrigatória para antimicrobiano (SNGPC), com a unidade. */
  patient_age: z.number().int().min(0).max(150).optional(),
  patient_age_unit: z.enum(["years", "months"]).optional(),
  usage: medicationUsageSchema.default("human"),
  buyer_name: z.string().trim().min(3).optional(),
  /** Documento do COMPRADOR (RG, CPF etc.): obrigatório para controlado, junto com tipo, órgão e UF (SNGPC). */
  buyer_document: z.string().trim().min(3).max(20).optional(),
  /** Tipo do documento do comprador (semântico). O código numérico do SNGPC é mapeado na exportação do XML. */
  buyer_document_type: buyerDocumentTypeSchema.optional(),
  buyer_document_issuer: z.string().trim().min(2).max(10).optional(),
  buyer_document_uf: z.string().trim().regex(/^[A-Za-z]{2}$/, "UF inválida").optional(),
  prescribed_on: isoDate,
  /** Numeração da notificação (A/B). Obrigatória para listas A e B. */
  notification_number: z.string().trim().min(1).max(30).optional(),
  is_electronic: z.boolean().default(false),
  /** Reservado para receita eletrônica / SNCR (não integrar ainda). */
  sncr_reference: z.string().trim().max(100).optional(),
});

/** dispensation.create — T2 planeja FEFO por item (lotes não vencidos) e chama rpc create_dispensation. */
export const createDispensationInput = z.object({
  prescription: prescriptionInputSchema,
  items: z
    .array(
      z.object({
        product_id: uuid,
        quantity: z.number().int().positive().max(999),
        /** Obrigatório para antimicrobiano (SNGPC usoProlongado); ignore nos demais. */
        prolonged_use: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(20),
});
export type CreateDispensationInput = z.infer<typeof createDispensationInput>;
export interface CreateDispensationOutput {
  prescription: Prescription;
  dispensation: Dispensation;
  items: DispensationItem[];
}

/** dispensation.finalize — SÓ farmacêutico RT (P0003 → RT_REQUIRED). */
export const finalizeDispensationInput = z.object({ dispensation_id: uuid });
export interface FinalizeDispensationOutput {
  dispensation: Dispensation;
  sale: Sale;
  movements: StockMovement[];
}

/** dispensation.cancel — só pendente. */
export const cancelDispensationInput = z.object({ dispensation_id: uuid });

/** dispensation.list — fila do RT (pendentes primeiro) e histórico. */
export const listDispensationsInput = pageQuerySchema.extend({
  status: z.array(z.enum(["pending", "finalized", "cancelled"])).optional(),
});
export interface DispensationRow {
  id: string;
  status: Dispensation["status"];
  created_at: string;
  created_by_name: string;
  finalized_at: string | null;
  finalized_by_name: string | null;
  patient_name: string;
  prescriber: string; // "Dra. Ana Souza — CRM 12345/BA"
  prescription_kind: Prescription["kind"];
  items: { product_name: string; lot_number: string; quantity: number }[];
}
export type ListDispensationsOutput = Page<DispensationRow>;

/** Tipos de receita aceitos por classe/lista — espelha public.required_prescription_kinds (para a UI orientar). */
export const PRESCRIPTION_KIND_LABEL: Record<z.infer<typeof prescriptionKindSchema>, string> = {
  notification_a: "Notificação de Receita A (amarela)",
  notification_b: "Notificação de Receita B (azul)",
  notification_special: "Notificação de Receita Especial (branca)",
  special_control: "Receita de Controle Especial (2 vias)",
  antimicrobial: "Receita de antimicrobiano (retenção)",
  common: "Receita simples (retida)",
};

export const ACTIONS_F3 = {
  "dispensation.create": "src/server/actions/dispensation.ts#createDispensation",
  "dispensation.finalize": "src/server/actions/dispensation.ts#finalizeDispensation",
  "dispensation.cancel": "src/server/actions/dispensation.ts#cancelDispensation",
  "dispensation.list": "src/server/actions/dispensation.ts#listDispensations",
} as const;
