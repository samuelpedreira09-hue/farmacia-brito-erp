/**
 * Mocks de audit.*, users.* e sngpc.* (F3, ADR-022/023) com a MESMA assinatura dos contratos
 * de api-f3.ts. audit.list e users.* têm action real no servidor; os sngpc.* ainda não (ADR-023
 * em implementação pelo T2), então só existem aqui.
 *
 * As regras do banco são espelhadas para a vitrine e os testes: só admin lê auditoria/usuários,
 * convite de farmacêutico RT exige CRF/UF e o último gerente ativo não pode ser rebaixado/desativado.
 */
import {
  BUYER_DOCUMENT_TYPE_LABEL,
  buyerDocumentTypeSchema,
  fail,
  ok,
  generateSngpcInventoryInput,
  generateSngpcMovementInput,
  getSngpcXmlInput,
  inviteUserInput,
  listAuditInput,
  listSngpcExportsInput,
  listUsersInput,
  updateSngpcSettingsInput,
  updateSngpcStatusInput,
  updateUserInput,
  type ActionResult,
  type AuditRow,
  type GenerateSngpcOutput,
  type GetSngpcXmlOutput,
  type ListAuditOutput,
  type ListSngpcExportsOutput,
  type ListUsersOutput,
  type Page,
  type SngpcExportRow,
  type SngpcSettingsOutput,
  type UserMutationOutput,
  type UserRow,
} from "@/lib/contracts";
import { getMockRole } from "./actions";

const delay = () => (process.env.NODE_ENV === "test" ? Promise.resolve() : new Promise((r) => setTimeout(r, 180)));

const FORBIDDEN = "Seu perfil não tem permissão para esta operação.";
const LAST_ADMIN_MESSAGE = "Não é possível rebaixar ou desativar o último gerente ativo.";

function fieldErrors(issues: { path: PropertyKey[]; message: string }[]): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const issue of issues) if (issue.path.length) (fields[issue.path.join(".")] ??= []).push(issue.message);
  return fields;
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function paginate<T>(rows: T[], page: number, pageSize: number): Page<T> {
  const start = (page - 1) * pageSize;
  return { rows: rows.slice(start, start + pageSize), total: rows.length, page, pageSize };
}

function sortRows<T extends object>(
  rows: T[],
  sort: { id: string; desc: boolean }[],
  fallback: (a: T, b: T) => number,
): T[] {
  const [first] = sort;
  if (!first) return [...rows].sort(fallback);
  const key = first.id as keyof T;
  return [...rows].sort((a, b) => {
    const va = a[key];
    const vb = b[key];
    let cmp: number;
    if (va == null && vb == null) cmp = 0;
    else if (va == null) cmp = 1;
    else if (vb == null) cmp = -1;
    else if (typeof va === "number" && typeof vb === "number") cmp = va - vb;
    else cmp = String(va).localeCompare(String(vb), "pt-BR");
    return (first.desc ? -cmp : cmp) || fallback(a, b);
  });
}

// ---------------------------------------------------------------------------
// Usuários (v_user_rows) — mesmos ids do MOCK_USERS para a sessão simulada
// ---------------------------------------------------------------------------
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const USER_SEED: UserRow[] = [
  {
    id: uid(1), full_name: "Ana Gerente", email: "ana.gerente@farmaciabrito.dev", role: "admin", active: true,
    crf_number: null, crf_uf: null, created_at: "2026-09-01T08:00:00-03:00", updated_at: "2026-11-20T10:12:00-03:00",
  },
  {
    id: uid(2), full_name: "Dr. Paulo RT", email: "paulo.rt@farmaciabrito.dev", role: "pharmacist", active: true,
    crf_number: "12345", crf_uf: "BA", created_at: "2026-09-01T08:10:00-03:00", updated_at: "2026-10-04T09:30:00-03:00",
  },
  {
    id: uid(3), full_name: "Carlos Balconista", email: "carlos.balconista@farmaciabrito.dev", role: "clerk", active: true,
    crf_number: null, crf_uf: null, created_at: "2026-09-12T14:20:00-03:00", updated_at: "2026-09-12T14:20:00-03:00",
  },
  {
    id: uid(4), full_name: "Joana Estoquista", email: "joana.estoque@farmaciabrito.dev", role: "stock_keeper", active: true,
    crf_number: null, crf_uf: null, created_at: "2026-09-15T09:45:00-03:00", updated_at: "2026-09-15T09:45:00-03:00",
  },
  {
    id: uid(5), full_name: "Mariana Souza", email: "mariana.souza@farmaciabrito.dev", role: "clerk", active: true,
    crf_number: null, crf_uf: null, created_at: "2026-10-02T11:00:00-03:00", updated_at: "2026-10-02T11:00:00-03:00",
  },
  {
    id: uid(6), full_name: "Rafael Lima", email: "rafael.lima@farmaciabrito.dev", role: "stock_keeper", active: false,
    crf_number: null, crf_uf: null, created_at: "2026-10-10T16:30:00-03:00", updated_at: "2026-11-05T08:05:00-03:00",
  },
  {
    id: uid(7), full_name: "Dra. Camila RT", email: "camila.rt@farmaciabrito.dev", role: "pharmacist", active: true,
    crf_number: "54321", crf_uf: "BA", created_at: "2026-10-18T08:15:00-03:00", updated_at: "2026-10-18T08:15:00-03:00",
  },
  {
    id: uid(8), full_name: "Bruno Almeida", email: "bruno.almeida@farmaciabrito.dev", role: "clerk", active: true,
    crf_number: null, crf_uf: null, created_at: "2026-11-03T10:40:00-03:00", updated_at: "2026-11-03T10:40:00-03:00",
  },
  {
    id: uid(9), full_name: "Fernanda Costa", email: "fernanda.costa@farmaciabrito.dev", role: "admin", active: false,
    crf_number: null, crf_uf: null, created_at: "2026-09-05T13:00:00-03:00", updated_at: "2026-11-01T09:00:00-03:00",
  },
];

/** Semente exposta para testes/vitrine (não muta: as mutações usam `userRows`). */
export const MOCK_USER_ROWS: readonly UserRow[] = USER_SEED;

let userRows: UserRow[] = USER_SEED.map((user) => ({ ...user }));

export function getMockUsers(): UserRow[] {
  return userRows.map((user) => ({ ...user }));
}

function requireAdmin(): ActionResult<never> | null {
  return getMockRole() === "admin" ? null : fail("FORBIDDEN", FORBIDDEN);
}

export async function mockListUsers(input: unknown): Promise<ActionResult<ListUsersOutput>> {
  await delay();
  const denied = requireAdmin();
  if (denied) return denied;
  const parsed = listUsersInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Confira os filtros informados.", fieldErrors(parsed.error.issues));
  const q = parsed.data;
  const term = q.q ? normalize(q.q) : null;
  const rows = userRows
    .filter((user) => !q.roles?.length || q.roles.includes(user.role))
    .filter((user) => q.active === undefined || user.active === q.active)
    .filter((user) =>
      !term ||
      [user.full_name, user.email ?? "", user.crf_number ?? ""].some((value) => normalize(value).includes(term)),
    );
  const sorted = sortRows(rows, q.sort, (a, b) => a.full_name.localeCompare(b.full_name, "pt-BR"));
  return ok(paginate(sorted, q.page, q.pageSize));
}

export async function mockInviteUser(input: unknown): Promise<ActionResult<UserMutationOutput>> {
  await delay();
  const denied = requireAdmin();
  if (denied) return denied;
  const parsed = inviteUserInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Confira os dados informados.", fieldErrors(parsed.error.issues));
  const data = parsed.data;
  if (userRows.some((user) => user.email?.toLowerCase() === data.email.toLowerCase())) {
    return fail("CONFLICT", "Já existe um usuário com este e-mail.", { email: ["Já existe um usuário com este e-mail."] });
  }
  const now = new Date().toISOString();
  const row: UserRow = {
    id: crypto.randomUUID(),
    full_name: data.full_name,
    email: data.email,
    role: data.role,
    active: true,
    crf_number: data.crf_number ?? null,
    crf_uf: data.crf_uf?.toUpperCase() ?? null,
    created_at: now,
    updated_at: now,
  };
  userRows = [...userRows, row];
  return ok({ ...row });
}

export async function mockUpdateUser(input: unknown): Promise<ActionResult<UserMutationOutput>> {
  await delay();
  const denied = requireAdmin();
  if (denied) return denied;
  const parsed = updateUserInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Confira os dados informados.", fieldErrors(parsed.error.issues));
  const { id, ...patch } = parsed.data;
  const index = userRows.findIndex((user) => user.id === id);
  const current = userRows[index];
  if (!current) return fail("NOT_FOUND", "Usuário não encontrado.");

  const demoting = patch.role !== undefined && patch.role !== "admin";
  const deactivating = patch.active === false;
  const stillHasAdmin = userRows.some((user) => user.id !== id && user.role === "admin" && user.active);
  if (current.role === "admin" && current.active && (demoting || deactivating) && !stillHasAdmin) {
    return fail("BUSINESS_RULE", LAST_ADMIN_MESSAGE);
  }

  const next: UserRow = {
    ...current,
    ...Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)),
    updated_at: new Date().toISOString(),
  };
  if (patch.crf_uf) next.crf_uf = patch.crf_uf.toUpperCase();
  userRows[index] = next;
  return ok({ ...next });
}

// ---------------------------------------------------------------------------
// Auditoria (v_audit_rows) — leitura só admin
// ---------------------------------------------------------------------------
const AUDIT_SEED: AuditRow[] = [
  {
    id: 112, table_name: "products", record_id: "10000000-0000-4000-8000-000000000003", action: "UPDATE",
    changed_at: "2026-12-02T09:14:00-03:00", changed_by: uid(1), changed_by_name: "Ana Gerente",
    changed_fields: ["sale_price"], old_data: { name: "Rivotril 2mg", sale_price: 32.9 },
    new_data: { name: "Rivotril 2mg", sale_price: 34.5 },
  },
  {
    id: 111, table_name: "lots", record_id: "20000000-0000-4000-8000-000000000012", action: "INSERT",
    changed_at: "2026-12-02T08:40:00-03:00", changed_by: uid(4), changed_by_name: "Joana Estoquista",
    changed_fields: [], old_data: null,
    new_data: { lot_number: "AMX-2508", expires_on: "2026-12-01", quantity: 12, supplier: "Drogal Distribuidora" },
  },
  {
    id: 110, table_name: "stock_movements", record_id: "9", action: "INSERT",
    changed_at: "2026-12-01T17:22:00-03:00", changed_by: null, changed_by_name: "Sistema",
    changed_fields: [], old_data: null,
    new_data: { lot_id: "20000000-0000-4000-8000-000000000002", type: "entry", quantity: 40, reason: "Carga inicial" },
  },
  {
    id: 109, table_name: "profiles", record_id: uid(5), action: "UPDATE",
    changed_at: "2026-12-01T15:05:00-03:00", changed_by: uid(1), changed_by_name: "Ana Gerente",
    changed_fields: ["role", "crf_number", "crf_uf"],
    old_data: { full_name: "Mariana Souza", role: "clerk", crf_number: null, crf_uf: null },
    new_data: { full_name: "Mariana Souza", role: "pharmacist", crf_number: "54321", crf_uf: "BA" },
  },
  {
    id: 108, table_name: "settings", record_id: "true", action: "UPDATE",
    changed_at: "2026-12-01T11:30:00-03:00", changed_by: uid(1), changed_by_name: "Ana Gerente",
    changed_fields: ["sngpc_transmitter_cpf"],
    old_data: { sngpc_transmitter_cpf: null }, new_data: { sngpc_transmitter_cpf: "12345678901" },
  },
  {
    id: 107, table_name: "sales", record_id: "1042", action: "INSERT",
    changed_at: "2026-11-30T18:12:00-03:00", changed_by: uid(3), changed_by_name: "Carlos Balconista",
    changed_fields: [], old_data: null, new_data: { total: 87.4, items: 3, status: "completed" },
  },
  {
    id: 106, table_name: "dispensations", record_id: "50000000-0000-4000-8000-000000000021", action: "UPDATE",
    changed_at: "2026-11-30T16:47:00-03:00", changed_by: uid(2), changed_by_name: "Dr. Paulo RT",
    changed_fields: ["status", "finalized_at", "finalized_by"],
    old_data: { status: "pending", finalized_at: null, finalized_by: null },
    new_data: { status: "finalized", finalized_at: "2026-11-30T16:47:00-03:00", finalized_by: uid(2) },
  },
  {
    id: 105, table_name: "suppliers", record_id: "40000000-0000-4000-8000-000000000001", action: "UPDATE",
    changed_at: "2026-11-29T10:15:00-03:00", changed_by: uid(1), changed_by_name: "Ana Gerente",
    changed_fields: ["phone"], old_data: { name: "Distribuidora Feira Med Ltda", phone: null },
    new_data: { name: "Distribuidora Feira Med Ltda", phone: "(75) 3221-4400" },
  },
  {
    id: 104, table_name: "nfe_imports", record_id: "60000000-0000-4000-8000-000000000031", action: "INSERT",
    changed_at: "2026-11-29T09:02:00-03:00", changed_by: uid(4), changed_by_name: "Joana Estoquista",
    changed_fields: [], old_data: null, new_data: { number: "123456", supplier_cnpj: "12345678000199", items: 18 },
  },
  {
    id: 103, table_name: "products", record_id: "10000000-0000-4000-8000-000000000011", action: "DELETE",
    changed_at: "2026-11-28T14:33:00-03:00", changed_by: uid(1), changed_by_name: "Ana Gerente",
    changed_fields: [], old_data: { name: "Dorflex — 36 comprimidos", classification: "free", active: false },
    new_data: null,
  },
  {
    id: 102, table_name: "inventory_counts", record_id: "70000000-0000-4000-8000-000000000041", action: "UPDATE",
    changed_at: "2026-11-28T08:20:00-03:00", changed_by: uid(1), changed_by_name: "Ana Gerente",
    changed_fields: ["status", "closed_at"], old_data: { status: "open", closed_at: null },
    new_data: { status: "closed", closed_at: "2026-11-28T08:20:00-03:00" },
  },
  {
    id: 101, table_name: "dispensation_items", record_id: "80000000-0000-4000-8000-000000000051", action: "INSERT",
    changed_at: "2026-11-27T19:05:00-03:00", changed_by: uid(2), changed_by_name: "Dr. Paulo RT",
    changed_fields: [], old_data: null,
    new_data: { product_name: "Clonazepam 2 mg", lot_number: "RIV-2409", quantity: 1 },
  },
];

/** Semente exposta para testes/vitrine. */
export const MOCK_AUDIT_ROWS: readonly AuditRow[] = AUDIT_SEED;

function auditSearchText(row: AuditRow): string {
  return normalize(
    [
      row.table_name,
      row.action,
      row.record_id,
      row.changed_by_name,
      row.changed_fields.join(" "),
      JSON.stringify(row.old_data ?? {}),
      JSON.stringify(row.new_data ?? {}),
    ].join(" "),
  );
}

export async function mockListAudit(input: unknown): Promise<ActionResult<ListAuditOutput>> {
  await delay();
  const denied = requireAdmin();
  if (denied) return denied;
  const parsed = listAuditInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Confira os filtros informados.", fieldErrors(parsed.error.issues));
  const q = parsed.data;
  if (q.from && q.to && q.from > q.to) {
    return fail("VALIDATION", "A data final deve ser igual ou posterior à inicial.");
  }
  const term = q.q ? normalize(q.q) : null;
  const rows = AUDIT_SEED.filter((row) => !q.tables?.length || q.tables.some((table) => table === row.table_name))
    .filter((row) => !q.actions?.length || q.actions.includes(row.action))
    .filter((row) => !q.from || row.changed_at.slice(0, 10) >= q.from)
    .filter((row) => !q.to || row.changed_at.slice(0, 10) <= q.to)
    .filter((row) => !term || auditSearchText(row).includes(term));
  const sorted = sortRows(rows, q.sort, (a, b) => b.changed_at.localeCompare(a.changed_at) || b.id - a.id);
  return ok(paginate(sorted, q.page, q.pageSize));
}

// ---------------------------------------------------------------------------
// SNGPC (ADR-023) — ainda sem actions reais: só mock
// ---------------------------------------------------------------------------
const MOCK_PHARMACY_CNPJ = "12345678000199";
/** .zip fictício: os testes só conferem presença/forma, o T2 gera o arquivo real. */
const MOCK_ZIP_BASE64 = "UEsDBAoAAAAAAAD///////////////////////////////////////////8=";

type SngpcSettingsState = Pick<SngpcSettingsOutput, "transmitter_cpf" | "document_codes">;

let sngpcSettings: SngpcSettingsState = { transmitter_cpf: null, document_codes: {} };

function sngpcMissing(): string[] {
  const missing: string[] = [];
  if (!MOCK_PHARMACY_CNPJ) missing.push("CNPJ da farmácia");
  if (!sngpcSettings.transmitter_cpf) missing.push("CPF do transmissor");
  for (const type of buyerDocumentTypeSchema.options) {
    if (!sngpcSettings.document_codes[type]) missing.push(`Código do documento ${BUYER_DOCUMENT_TYPE_LABEL[type]}`);
  }
  return missing;
}

export function getMockSngpcSettings(): SngpcSettingsOutput {
  return {
    pharmacy_cnpj: MOCK_PHARMACY_CNPJ,
    transmitter_cpf: sngpcSettings.transmitter_cpf,
    document_codes: { ...sngpcSettings.document_codes },
    missing: sngpcMissing(),
  };
}

/** sngpc.getSettings — admin ou farmacêutico RT (a tela é só admin, mas o RT usa o XML). */
export async function mockGetSngpcSettings(): Promise<ActionResult<SngpcSettingsOutput>> {
  await delay();
  if (getMockRole() !== "admin" && getMockRole() !== "pharmacist") return fail("FORBIDDEN", FORBIDDEN);
  return ok(getMockSngpcSettings());
}

const EXPORT_SEED: SngpcExportRow[] = [
  {
    id: "90000000-0000-4000-8000-000000000061", kind: "movement", period_from: "2026-11-01", period_to: "2026-11-30",
    status: "accepted", filename: "sngpc-movimento-2026-11.xml", movements: 38, notes: null,
    created_at: "2026-12-01T09:00:00-03:00", created_by_name: "Ana Gerente",
  },
  {
    id: "90000000-0000-4000-8000-000000000062", kind: "inventory", period_from: "2026-11-30", period_to: "2026-11-30",
    status: "generated", filename: "sngpc-inventario-2026-11-30.xml", movements: 12, notes: null,
    created_at: "2026-12-01T09:05:00-03:00", created_by_name: "Dr. Paulo RT",
  },
];

let sngpcExports: SngpcExportRow[] = EXPORT_SEED.map((row) => ({ ...row }));

const sngpcXml = (root: "mensagemSNGPC" | "mensagemSNGPCInventario", cpf: string, extra: string) =>
  `<?xml version="1.0" encoding="ISO-8859-1"?>\n<${root} xmlns="urn:sngpc-schema">\n  <cabecalho><cnpjEmissor>12345678000199</cnpjEmissor><cpfTransmissor>${cpf}</cpfTransmissor>${extra}</cabecalho>\n  <corpo/>\n</${root}>`;

export async function mockGenerateSngpcMovement(input: unknown): Promise<ActionResult<GenerateSngpcOutput>> {
  await delay();
  if (getMockRole() !== "admin" && getMockRole() !== "pharmacist") return fail("FORBIDDEN", FORBIDDEN);
  const parsed = generateSngpcMovementInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Confira o período informado.", fieldErrors(parsed.error.issues));
  if (!sngpcSettings.transmitter_cpf) {
    return fail("BUSINESS_RULE", "Falta o CPF do transmissor do SNGPC. Configure em Configurações → SNGPC.");
  }
  const row: SngpcExportRow = {
    id: crypto.randomUUID(), kind: "movement", period_from: parsed.data.from, period_to: parsed.data.to,
    status: "generated", filename: `sngpc-movimento-${parsed.data.from}-a-${parsed.data.to}.xml`,
    movements: 0, notes: null, created_at: new Date().toISOString(), created_by_name: "Ana Gerente",
  };
  sngpcExports = [row, ...sngpcExports];
  return ok({
    export: row,
    xml: sngpcXml("mensagemSNGPC", sngpcSettings.transmitter_cpf, `<dataInicio>${parsed.data.from}</dataInicio><dataFim>${parsed.data.to}</dataFim>`),
    zip_base64: MOCK_ZIP_BASE64,
    warnings: ["Ajustes de inventário de controlados não entram no XML de movimentação."],
  });
}

export async function mockGenerateSngpcInventory(input: unknown): Promise<ActionResult<GenerateSngpcOutput>> {
  await delay();
  if (getMockRole() !== "admin" && getMockRole() !== "pharmacist") return fail("FORBIDDEN", FORBIDDEN);
  const parsed = generateSngpcInventoryInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Informe a data do inventário.", fieldErrors(parsed.error.issues));
  if (!sngpcSettings.transmitter_cpf) {
    return fail("BUSINESS_RULE", "Falta o CPF do transmissor do SNGPC. Configure em Configurações → SNGPC.");
  }
  const row: SngpcExportRow = {
    id: crypto.randomUUID(), kind: "inventory", period_from: parsed.data.date, period_to: parsed.data.date,
    status: "generated", filename: `sngpc-inventario-${parsed.data.date}.xml`, movements: 0, notes: null,
    created_at: new Date().toISOString(), created_by_name: "Ana Gerente",
  };
  sngpcExports = [row, ...sngpcExports];
  return ok({
    export: row,
    xml: sngpcXml("mensagemSNGPCInventario", sngpcSettings.transmitter_cpf, `<data>${parsed.data.date}</data>`),
    zip_base64: MOCK_ZIP_BASE64,
    warnings: [],
  });
}

export async function mockListSngpcExports(input: unknown): Promise<ActionResult<ListSngpcExportsOutput>> {
  await delay();
  if (getMockRole() !== "admin" && getMockRole() !== "pharmacist") return fail("FORBIDDEN", FORBIDDEN);
  const parsed = listSngpcExportsInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Confira os filtros informados.", fieldErrors(parsed.error.issues));
  const q = parsed.data;
  const rows = sngpcExports.filter((row) => !q.kind || row.kind === q.kind);
  const sorted = sortRows(rows, q.sort, (a, b) => b.created_at.localeCompare(a.created_at));
  return ok(paginate(sorted, q.page, q.pageSize));
}

export async function mockGetSngpcXml(input: unknown): Promise<ActionResult<GetSngpcXmlOutput>> {
  await delay();
  if (getMockRole() !== "admin" && getMockRole() !== "pharmacist") return fail("FORBIDDEN", FORBIDDEN);
  const parsed = getSngpcXmlInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Exportação inválida.", fieldErrors(parsed.error.issues));
  const row = sngpcExports.find((item) => item.id === parsed.data.id);
  if (!row) return fail("NOT_FOUND", "Exportação não encontrada.");
  const root = row.kind === "movement" ? "mensagemSNGPC" : "mensagemSNGPCInventario";
  return ok({
    filename: row.filename,
    xml: sngpcXml(root, sngpcSettings.transmitter_cpf ?? "", `<dataInicio>${row.period_from}</dataInicio><dataFim>${row.period_to}</dataFim>`),
    zip_base64: MOCK_ZIP_BASE64,
  });
}

export async function mockUpdateSngpcStatus(input: unknown): Promise<ActionResult<SngpcExportRow>> {
  await delay();
  if (getMockRole() !== "admin" && getMockRole() !== "pharmacist") return fail("FORBIDDEN", FORBIDDEN);
  const parsed = updateSngpcStatusInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Confira o status informado.", fieldErrors(parsed.error.issues));
  const index = sngpcExports.findIndex((row) => row.id === parsed.data.id);
  const current = sngpcExports[index];
  if (!current) return fail("NOT_FOUND", "Exportação não encontrada.");
  const next: SngpcExportRow = {
    ...current,
    status: parsed.data.status,
    notes: parsed.data.notes ?? current.notes,
  };
  sngpcExports[index] = next;
  return ok({ ...next });
}

/** sngpc.updateSettings — só admin (ADR-023). Campos em branco não apagam o que já está gravado. */
export async function mockUpdateSngpcSettings(input: unknown): Promise<ActionResult<SngpcSettingsOutput>> {
  await delay();
  const denied = requireAdmin();
  if (denied) return denied;
  const parsed = updateSngpcSettingsInput.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Confira os dados informados.", fieldErrors(parsed.error.issues));
  const { transmitter_cpf, document_codes } = parsed.data;
  const hasCodes = document_codes !== undefined && Object.keys(document_codes).length > 0;
  if (transmitter_cpf === undefined && !hasCodes) {
    return fail("VALIDATION", "Informe o CPF do transmissor ou ao menos um código de documento.");
  }
  if (transmitter_cpf !== undefined) sngpcSettings.transmitter_cpf = transmitter_cpf;
  if (hasCodes) sngpcSettings.document_codes = { ...sngpcSettings.document_codes, ...document_codes };
  return ok(getMockSngpcSettings());
}

/** Só para testes: volta ao estado inicial (usuários, configurações e exportações do mock). */
export function resetAdminMocks(): void {
  userRows = USER_SEED.map((user) => ({ ...user }));
  sngpcSettings = { transmitter_cpf: null, document_codes: {} };
  sngpcExports = EXPORT_SEED.map((row) => ({ ...row }));
}
