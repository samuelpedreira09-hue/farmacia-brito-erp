/**
 * Contratos da F3 — Controlados (receita + dispensação). Regras no banco: migração 20261203000100 (ADR-019).
 * Toda action retorna ActionResult<Output>. Dono: Maestro.
 */
import { z } from "zod";
import { appRoleSchema, buyerDocumentTypeSchema, medicationUsageSchema, prescriberCouncilSchema, prescriptionKindSchema } from "./enums";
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

// =====================================================================
// Relatórios (ADR-021) — rpc report_* (só leitura). Telas: /relatorios.
// =====================================================================
const reportRange = z
  .object({ from: isoDate, to: isoDate })
  .refine((v) => v.from <= v.to, { path: ["to"], message: "A data final deve ser igual ou posterior à inicial" });

export const reportAbcInput = reportRange;
export interface AbcRow {
  product_id: string;
  product_name: string;
  units: number;
  revenue: number;
  share: number;            // 0..1
  cumulative_share: number; // 0..1
  abc_class: "A" | "B" | "C";
}

export const reportTurnoverInput = reportRange;
export interface TurnoverRow {
  product_id: string;
  product_name: string;
  units_sold: number;
  sellable_balance: number;
  avg_daily_sales: number;
  coverage_days: number | null; // null = sem venda no período
  turnover: number | null;      // null = sem saldo
}

export const reportLossesInput = reportRange;
export interface LossRow {
  month: string; // yyyy-MM-01
  product_id: string;
  product_name: string;
  type: "loss" | "expiry";
  loss_reason_code: number | null; // LOSS_REASON_LABEL
  units: number;
  value: number;
}

export const reportPurchaseSuggestionInput = z.object({
  cover_days: z.number().int().min(1).max(180).default(30),
  history_days: z.number().int().min(7).max(365).default(90),
});
export interface PurchaseSuggestionRow {
  product_id: string;
  product_name: string;
  sellable_balance: number;
  min_stock: number;
  avg_daily_sales: number;
  suggested_quantity: number;
  last_unit_cost: number | null;
  supplier_id: string | null;
  supplier_name: string | null;
}

export const ACTIONS_F3_REPORTS = {
  "reports.abc": "src/server/actions/reports.ts#reportAbc",
  "reports.turnover": "src/server/actions/reports.ts#reportTurnover",
  "reports.losses": "src/server/actions/reports.ts#reportLosses",
  "reports.purchaseSuggestion": "src/server/actions/reports.ts#reportPurchaseSuggestion",
} as const;

// =====================================================================
// Auditoria (ADR-022) — v_audit_rows (só admin lê; RLS). Tela: /configuracoes/auditoria.
// =====================================================================
export const auditTableSchema = z.enum([
  "profiles", "settings", "products", "lots", "stock_movements", "suppliers", "nfe_imports",
  "sales", "prescriptions", "dispensations", "dispensation_items", "inventory_counts", "inventory_count_items",
]);
export const listAuditInput = pageQuerySchema.extend({
  tables: z.array(auditTableSchema).optional(),
  actions: z.array(z.enum(["INSERT", "UPDATE", "DELETE"])).optional(),
  changed_by: uuid.optional(),
  record_id: z.string().max(64).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
export type ListAuditInput = z.infer<typeof listAuditInput>;
export interface AuditRow {
  id: number;
  table_name: string;
  record_id: string;
  action: "INSERT" | "UPDATE" | "DELETE";
  changed_at: string;
  changed_by: string | null;
  changed_by_name: string; // "Sistema" quando não há usuário (carga/seed)
  changed_fields: string[]; // só em UPDATE
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
}
export type ListAuditOutput = Page<AuditRow>;

// =====================================================================
// Usuários e permissões (ADR-022) — só admin. Tela: /configuracoes/usuarios.
// =====================================================================
export const listUsersInput = pageQuerySchema.extend({
  roles: z.array(appRoleSchema).optional(),
  active: z.boolean().optional(),
});
export interface UserRow {
  id: string;
  full_name: string;
  email: string | null;
  role: z.infer<typeof appRoleSchema>;
  active: boolean;
  crf_number: string | null;
  crf_uf: string | null;
  created_at: string;
  updated_at: string;
}
export type ListUsersOutput = Page<UserRow>;

const crfFields = {
  crf_number: z.string().trim().regex(/^[0-9]{3,8}$/, "CRF inválido").optional(),
  crf_uf: z.string().trim().regex(/^[A-Za-z]{2}$/, "UF inválida").optional(),
};
const pharmacistNeedsCrf = <T extends z.ZodType<{ role?: string; crf_number?: string; crf_uf?: string }>>(s: T) =>
  s.refine((v) => v.role !== "pharmacist" || (!!v.crf_number && !!v.crf_uf), {
    path: ["crf_number"],
    message: "Farmacêutico RT exige CRF e UF",
  });

/** users.invite — cria o usuário no Supabase Auth (convite por e-mail) + perfil. Exige SUPABASE_SECRET_KEY no servidor;
 *  sem ela → INTERNAL "Convite indisponível: configure a chave secreta do Supabase no servidor." */
export const inviteUserInput = pharmacistNeedsCrf(
  z.object({
    email: z.email("Informe um e-mail válido"),
    full_name: z.string().trim().min(3, "Informe o nome completo").max(120),
    role: appRoleSchema,
    ...crfFields,
  }),
);
export type InviteUserInput = z.infer<typeof inviteUserInput>;

/** users.update — papel, ativo, nome, CRF. O banco recusa rebaixar/desativar o último gerente ativo (BUSINESS_RULE). */
export const updateUserInput = pharmacistNeedsCrf(
  z.object({
    id: uuid,
    full_name: z.string().trim().min(3).max(120).optional(),
    role: appRoleSchema.optional(),
    active: z.boolean().optional(),
    ...crfFields,
  }),
);
export type UpdateUserInput = z.infer<typeof updateUserInput>;
export type UserMutationOutput = UserRow;

export const ACTIONS_F3_ADMIN = {
  "audit.list": "src/server/actions/audit.ts#listAudit",
  "users.list": "src/server/actions/users.ts#listUsers",
  "users.invite": "src/server/actions/users.ts#inviteUser",
  "users.update": "src/server/actions/users.ts#updateUser",
} as const;

// =====================================================================
// SNGPC — exportação (ADR-023). Layout: docs/sngpc/layout-v2.md. Só admin/pharmacist.
// =====================================================================
const period31 = z
  .object({ from: isoDate, to: isoDate })
  .refine((v) => v.from <= v.to, { path: ["to"], message: "A data final deve ser igual ou posterior à inicial" })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= 31, {
    path: ["to"], message: "O período do SNGPC deve ter no máximo 31 dias",
  });

/** sngpc.generateMovement — monta o XML (iso-8859-1, urn:sngpc-schema) do período a partir de v_sngpc_movements,
 *  grava em sngpc_exports e devolve o arquivo. Bloqueia (BUSINESS_RULE, com a lista) se faltar: CPF do transmissor,
 *  CNPJ da farmácia, código de documento de algum tipo usado, registro ANVISA de algum produto. */
export const generateSngpcMovementInput = period31;
export interface SngpcExportRow {
  id: string;
  kind: "movement" | "inventory";
  period_from: string;
  period_to: string;
  status: "generated" | "sent" | "accepted" | "rejected";
  filename: string;
  movements: number;
  notes: string | null;
  created_at: string;
  created_by_name?: string;
}
export interface GenerateSngpcOutput {
  export: SngpcExportRow;
  xml: string;          // XML em texto (para conferência na tela)
  /** .zip (ISO-8859-1 dentro) pronto para envio à Anvisa, em base64; o navegador baixa como `${filename}.zip`. */
  zip_base64: string;
  warnings: string[];   // ex.: "3 ajustes de inventário de controlados não entram no XML de movimentação"
}

/** sngpc.generateInventory — XML de inventário (mensagemSNGPCInventario) com o saldo por lote na data. */
export const generateSngpcInventoryInput = z.object({ date: isoDate });

export const listSngpcExportsInput = pageQuerySchema.extend({ kind: z.enum(["movement", "inventory"]).optional() });
export type ListSngpcExportsOutput = Page<SngpcExportRow>;

/** sngpc.getXml — devolve o XML guardado e o .zip recalculado a partir dele (reenvio). */
export interface GetSngpcXmlOutput {
  filename: string;
  xml: string;
  zip_base64: string;
}
export const getSngpcXmlInput = z.object({ id: uuid });

/** sngpc.updateStatus — marca enviado/aceito/rejeitado (o envio à Anvisa é feito pelo RT no portal/API da Anvisa). */
export const updateSngpcStatusInput = z.object({
  id: uuid,
  status: z.enum(["sent", "accepted", "rejected"]),
  notes: z.string().trim().max(500).optional(),
});

/** sngpc.getSettings — só admin/pharmacist: o que já está configurado (para a tela preencher o formulário). */
export interface SngpcSettingsOutput {
  pharmacy_cnpj: string | null;
  transmitter_cpf: string | null;
  document_codes: Partial<Record<z.infer<typeof buyerDocumentTypeSchema>, string>>;
  /** O que ainda falta para gerar o XML (ex.: "CNPJ da farmácia", "código do documento RG"). */
  missing: string[];
}

/** sngpc.updateSettings — só admin: CPF do transmissor e códigos st_TipoDocumento (do XSD oficial).
 *  SAÍDA: SngpcSettingsOutput (mesmo formato do getSettings, com missing[] recalculado). */
export const updateSngpcSettingsInput = z.object({
  transmitter_cpf: z.string().trim().regex(/^[0-9]{11}$/, "CPF do transmissor deve ter 11 dígitos").optional(),
  // Zod 4: z.record(enum) exige TODAS as chaves; partialRecord permite gravar só os tipos informados (achado do T4)
  document_codes: z.partialRecord(buyerDocumentTypeSchema, z.string().trim().regex(/^[0-9]{1,2}$/, "Código numérico do SNGPC")).optional(),
});

export const ACTIONS_F3_SNGPC = {
  "sngpc.generateMovement": "src/server/actions/sngpc.ts#generateSngpcMovement",
  "sngpc.generateInventory": "src/server/actions/sngpc.ts#generateSngpcInventory",
  "sngpc.list": "src/server/actions/sngpc.ts#listSngpcExports",
  "sngpc.getXml": "src/server/actions/sngpc.ts#getSngpcXml",
  "sngpc.updateStatus": "src/server/actions/sngpc.ts#updateSngpcStatus",
  "sngpc.updateSettings": "src/server/actions/sngpc.ts#updateSngpcSettings",
  "sngpc.getSettings": "src/server/actions/sngpc.ts#getSngpcSettings",
} as const;
