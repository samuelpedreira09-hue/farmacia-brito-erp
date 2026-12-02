/**
 * Mocks de dispensation.* (F3) com a MESMA assinatura do contrato api-f3.ts. Usam o banco em memória
 * (store.ts) e replicam as regras do banco (ADR-019) para a UI poder ser exercitada sem o T2.
 */
import {
  cancelDispensationInput,
  createDispensationInput,
  fail,
  finalizeDispensationInput,
  listDispensationsInput,
  ok,
  type ActionResult,
  type CreateDispensationOutput,
  type Dispensation,
  type DispensationItem,
  type DispensationRow,
  type FinalizeDispensationOutput,
  type ListDispensationsOutput,
  type Prescription,
} from "@/lib/contracts";
import { addDaysIsoUtc } from "../date-math";
import { hasAntimicrobial, hasControlled, needsNotification, requiredKinds, validityDays } from "../prescription-rules";
import { getMockRole } from "./actions";
import { getMockDb, lotBalance, userName } from "./store";

const ROLE_USER_ID = {
  admin: "00000000-0000-4000-8000-000000000001",
  pharmacist: "00000000-0000-4000-8000-000000000002",
  clerk: "00000000-0000-4000-8000-000000000003",
  stock_keeper: "00000000-0000-4000-8000-000000000004",
} as const;

const COUNCIL_TITLE = { CRM: "Dr(a).", CRO: "Dr(a).", CRMV: "Dr(a).", COREN: "", CRF: "", RMS: "" } as const;

interface Stored {
  prescription: Prescription;
  dispensation: Dispensation;
  items: DispensationItem[];
}

let store: Stored[] = [];
let seq = 1;

export function resetMockDispensations(): void {
  store = [];
  seq = 1;
}

const uuidFor = (prefix: string, n: number) => `${prefix}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = () => new Date().toISOString();
const delay = () => (process.env.NODE_ENV === "test" ? Promise.resolve() : new Promise((r) => setTimeout(r, 180)));

function toRow(s: Stored): DispensationRow {
  const db = getMockDb();
  const p = s.prescription;
  const title = COUNCIL_TITLE[p.prescriber_council];
  return {
    id: s.dispensation.id,
    status: s.dispensation.status,
    created_at: s.dispensation.created_at,
    created_by_name: userName(s.dispensation.created_by),
    finalized_at: s.dispensation.finalized_at,
    finalized_by_name: s.dispensation.finalized_by ? userName(s.dispensation.finalized_by) : null,
    patient_name: p.patient_name,
    prescriber: `${title ? `${title} ` : ""}${p.prescriber_name} — ${p.prescriber_council} ${p.prescriber_number}/${p.prescriber_uf}`,
    prescription_kind: p.kind,
    items: s.items.map((i) => ({
      product_name: db.products.find((x) => x.id === i.product_id)?.name ?? "Produto",
      lot_number: db.lots.find((l) => l.id === i.lot_id)?.lot_number ?? "—",
      quantity: i.quantity,
    })),
  };
}

export async function mockCreateDispensation(input: unknown): Promise<ActionResult<CreateDispensationOutput>> {
  await delay();
  const parsed = createDispensationInput.safeParse(input);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) (fields[issue.path.join(".")] ??= []).push(issue.message);
    return fail("VALIDATION", "Confira os dados da receita.", fields);
  }
  const { prescription: pin, items } = parsed.data;
  const db = getMockDb();
  const today = db.today;
  if (pin.prescribed_on > today) return fail("BUSINESS_RULE", "A data da receita não pode ser futura.");
  if (addDaysIsoUtc(pin.prescribed_on, validityDays(pin.kind)) < today) {
    const [y, m, d] = pin.prescribed_on.split("-");
    return fail("BUSINESS_RULE", `Receita vencida: emitida em ${d}/${m}/${y}, validade de ${validityDays(pin.kind)} dias.`);
  }

  const lines: DispensationItem[] = [];
  const dispensationId = uuidFor("80000000", seq);
  const ruleItems = [];
  for (const it of items) {
    const product = db.products.find((p) => p.id === it.product_id && p.active);
    if (!product) return fail("BUSINESS_RULE", "Produto não encontrado ou inativo.");
    const kinds = requiredKinds(product.classification, product.controlled_list);
    if (!kinds) return fail("BUSINESS_RULE", `${product.name} não exige receita retida: venda pelo Balcão.`);
    if (!kinds.includes(pin.kind)) {
      return fail("BUSINESS_RULE", `Tipo de receita incompatível com ${product.name} (${product.controlled_list ?? product.classification}).`);
    }
    if (product.classification === "antimicrobial" && it.prolonged_use === undefined) {
      return fail("BUSINESS_RULE", `Informe se o uso de ${product.name} é prolongado (SNGPC).`);
    }
    ruleItems.push(product);
    // FEFO: lotes não vencidos com saldo.
    let missing = it.quantity;
    const lots = db.lots
      .filter((l) => l.product_id === product.id && l.expires_on >= today && lotBalance(db, l.id) > 0)
      .sort((a, b) => a.expires_on.localeCompare(b.expires_on) || a.created_at.localeCompare(b.created_at) || a.lot_number.localeCompare(b.lot_number));
    for (const lot of lots) {
      if (missing === 0) break;
      const take = Math.min(missing, lotBalance(db, lot.id));
      lines.push({
        id: uuidFor("81000000", seq * 100 + lines.length),
        dispensation_id: dispensationId,
        product_id: product.id,
        lot_id: lot.id,
        quantity: take,
        prolonged_use: product.classification === "antimicrobial" ? (it.prolonged_use ?? null) : null,
      });
      missing -= take;
    }
    if (missing > 0) return fail("INSUFFICIENT_STOCK", `Saldo insuficiente para ${product.name}.`);
  }
  if (needsNotification(ruleItems) && (!pin.patient_document || !pin.notification_number)) {
    return fail("BUSINESS_RULE", "Listas A e B exigem documento do paciente e número da notificação.");
  }
  if (hasControlled(ruleItems) && (!pin.buyer_name || !pin.buyer_document || !pin.buyer_document_type || !pin.buyer_document_issuer || !pin.buyer_document_uf)) {
    return fail("BUSINESS_RULE", "Controlado exige os dados do comprador: nome, tipo, número, órgão expedidor e UF do documento.");
  }
  if (hasAntimicrobial(ruleItems) && (pin.patient_age === undefined || !pin.patient_sex)) {
    return fail("BUSINESS_RULE", "Antimicrobiano exige idade e sexo do paciente.");
  }
  if (hasControlled(ruleItems) && pin.usage === "human" && !["CRO", "CRF", "CRM", "RMS"].includes(pin.prescriber_council)) {
    return fail("BUSINESS_RULE", "Para controlado de uso humano, o conselho do prescritor deve ser CRM, CRO, CRF ou RMS.");
  }
  if (pin.usage === "veterinary" && pin.prescriber_council !== "CRMV") {
    return fail("BUSINESS_RULE", "Uso veterinário exige prescritor com CRMV.");
  }

  const userId = ROLE_USER_ID[getMockRole()];
  const prescription: Prescription = {
    id: uuidFor("82000000", seq),
    kind: pin.kind,
    prescriber_name: pin.prescriber_name,
    prescriber_council: pin.prescriber_council,
    prescriber_number: pin.prescriber_number,
    prescriber_uf: pin.prescriber_uf.toUpperCase(),
    patient_name: pin.patient_name,
    patient_document: pin.patient_document ?? null,
    patient_birth_date: pin.patient_birth_date ?? null,
    patient_sex: pin.patient_sex ?? null,
    patient_age: pin.patient_age ?? null,
    patient_age_unit: pin.patient_age_unit ?? null,
    usage: pin.usage,
    buyer_name: pin.buyer_name ?? null,
    buyer_document: pin.buyer_document ?? null,
    buyer_document_type: pin.buyer_document_type ?? null,
    buyer_document_issuer: pin.buyer_document_issuer ?? null,
    buyer_document_uf: pin.buyer_document_uf?.toUpperCase() ?? null,
    prescribed_on: pin.prescribed_on,
    notification_number: pin.notification_number ?? null,
    is_electronic: pin.is_electronic,
    sncr_reference: pin.sncr_reference ?? null,
    storage_path: null,
    created_by: userId,
    created_at: now(),
  };
  const dispensation: Dispensation = {
    id: dispensationId,
    prescription_id: prescription.id,
    sale_id: null,
    status: "pending",
    created_by: userId,
    created_at: now(),
    finalized_by: null,
    finalized_at: null,
    sngpc_exported_at: null,
  };
  seq++;
  store.push({ prescription, dispensation, items: lines });
  return ok({ prescription, dispensation, items: lines });
}

export async function mockFinalizeDispensation(input: unknown): Promise<ActionResult<FinalizeDispensationOutput>> {
  await delay();
  const parsed = finalizeDispensationInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Dispensação inválida.");
  if (getMockRole() !== "pharmacist") return fail("RT_REQUIRED", "Somente o farmacêutico RT pode finalizar a dispensação.");
  const found = store.find((s) => s.dispensation.id === parsed.data.dispensation_id);
  if (!found) return fail("NOT_FOUND", "Dispensação não encontrada.");
  if (found.dispensation.status !== "pending") return fail("BUSINESS_RULE", "Esta dispensação não está pendente.");
  const db = getMockDb();
  const userId = ROLE_USER_ID.pharmacist;
  const at = now();
  const saleId = uuidFor("83000000", seq++);
  const movements = found.items.map((i) => {
    const mv = {
      id: db.nextMovementId++,
      lot_id: i.lot_id,
      product_id: i.product_id,
      type: "sale" as const,
      quantity: -i.quantity,
      reason: "Dispensação com receita",
      user_id: userId,
      occurred_at: at,
      sale_id: saleId,
      dispensation_id: found.dispensation.id,
      nfe_import_id: null,
      inventory_count_id: null,
      transfer_group: null,
      reverses_movement_id: null,
    };
    db.movements.push(mv);
    return mv;
  });
  const total = found.items.reduce((s, i) => s + (db.products.find((p) => p.id === i.product_id)?.sale_price ?? 0) * i.quantity, 0);
  found.dispensation = { ...found.dispensation, status: "finalized", sale_id: saleId, finalized_by: userId, finalized_at: at };
  return ok({
    dispensation: found.dispensation,
    sale: { id: saleId, status: "completed", total_amount: Math.round(total * 100) / 100, sold_by: userId, created_at: at, completed_at: at, cancelled_at: null, cancel_reason: null },
    movements,
  });
}

export async function mockCancelDispensation(input: unknown): Promise<ActionResult<Dispensation>> {
  await delay();
  const parsed = cancelDispensationInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Dispensação inválida.");
  const found = store.find((s) => s.dispensation.id === parsed.data.dispensation_id);
  if (!found) return fail("NOT_FOUND", "Dispensação não encontrada.");
  if (found.dispensation.status !== "pending") return fail("BUSINESS_RULE", "Só é possível cancelar uma dispensação pendente.");
  found.dispensation = { ...found.dispensation, status: "cancelled" };
  return ok(found.dispensation);
}

export async function mockListDispensations(input: unknown): Promise<ActionResult<ListDispensationsOutput>> {
  await delay();
  const parsed = listDispensationsInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Filtro inválido.");
  const q = parsed.data;
  const term = q.q?.toLowerCase();
  const rows = store
    .map(toRow)
    .filter((r) => !q.status?.length || q.status.includes(r.status))
    .filter((r) => !term || [r.patient_name, r.prescriber, ...r.items.map((i) => i.product_name)].some((v) => v.toLowerCase().includes(term)))
    .sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending") || b.created_at.localeCompare(a.created_at));
  const start = (q.page - 1) * q.pageSize;
  return ok({ rows: rows.slice(start, start + q.pageSize), total: rows.length, page: q.page, pageSize: q.pageSize });
}
