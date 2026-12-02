import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, createTestDb, createUser } from "./harness";

let db: PGlite;
let keeper: string, clerk: string, rt: string;
let clonazepam: string, amoxicilina: string, ozempic: string, dipirona: string;

const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;
const product = async (sql: string) => (await one<{ id: string }>(sql)).id;

async function lot(p: string, n: string, exp: string, qty: number) {
  return asUser(db, keeper, async () =>
    (await one<{ r: { lot: { id: string } } }>(`select register_entry($1, $2, ${exp}, $3, 'NF') as r`, [p, n, qty])).r.lot.id,
  );
}
const presc = (kind: string, extra: Record<string, unknown> = {}) => ({
  kind, prescriber_name: "Dra. Ana Souza", prescriber_council: "CRM", prescriber_number: "12345", prescriber_uf: "ba",
  patient_name: "João Lima", patient_age: 40, patient_age_unit: "years", patient_sex: "M",
  buyer_name: "Maria Lima", buyer_document: "1234567", buyer_document_type: "rg", buyer_document_issuer: "ssp", buyer_document_uf: "ba",
  prescribed_on: new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10), ...extra,
});
const create = (user: string, p: object, lines: object[]) =>
  asUser(db, user, () =>
    one<{ r: { dispensation: { id: string; status: string } } }>("select create_dispensation($1::jsonb, $2::jsonb) as r", [
      JSON.stringify(p), JSON.stringify(lines),
    ]),
  );
const bal = async (lotId: string) => (await one<{ b: number }>("select balance as b from lot_balances where lot_id = $1", [lotId])).b;

beforeAll(async () => {
  db = await createTestDb();
  keeper = await createUser(db, "stock_keeper");
  clerk = await createUser(db, "clerk");
  rt = await createUser(db, "pharmacist");
  clonazepam = await product("insert into products (name, classification, controlled_list, sale_price) values ('Clonazepam 2mg', 'controlled', 'B1', 20) returning id");
  amoxicilina = await product("insert into products (name, classification, sale_price) values ('Amoxicilina 500mg', 'antimicrobial', 30) returning id");
  ozempic = await product("insert into products (name, classification, sale_price) values ('Ozempic 1mg', 'glp1', 900) returning id");
  dipirona = await product("insert into products (name, sale_price) values ('Dipirona', 9) returning id");
});

describe("dispensação (ADR-019)", () => {
  it("balconista registra; só o RT finaliza; estoque baixa só na finalização e gera venda", async () => {
    const l = await lot(clonazepam, "C1", "app_today() + 200", 10);
    const { r } = await create(clerk, presc("notification_b", { patient_document: "52998224725", notification_number: "BA123" }), [
      { product_id: clonazepam, quantity: 2, allocations: [{ lot_id: l, quantity: 2 }] },
    ]);
    expect(r.dispensation.status).toBe("pending");
    expect(await bal(l)).toBe(10);
    await expect(asUser(db, clerk, () => db.query("select finalize_dispensation($1)", [r.dispensation.id]))).rejects.toThrow(/farmacêutico RT/);
    const { f } = await asUser(db, rt, () =>
      one<{ f: { dispensation: { status: string; finalized_by: string }; sale: { total_amount: number } } }>(
        "select finalize_dispensation($1) as f", [r.dispensation.id]),
    );
    expect(f.dispensation.status).toBe("finalized");
    expect(f.dispensation.finalized_by).toBe(rt);
    expect(Number(f.sale.total_amount)).toBe(40);
    expect(await bal(l)).toBe(8);
    const ledger = await asUser(db, rt, () => one<{ n: number }>("select count(*)::int as n from v_controlled_ledger where dispensation_id = $1", [r.dispensation.id]));
    expect(ledger.n).toBe(1);
  });

  it("lista B sem documento do paciente é recusada", async () => {
    const l = await lot(clonazepam, "C2", "app_today() + 200", 5);
    await expect(create(clerk, presc("notification_b"), [
      { product_id: clonazepam, quantity: 1, allocations: [{ lot_id: l, quantity: 1 }] },
    ])).rejects.toThrow(/documento do paciente/);
  });

  it("tipo de receita incompatível é recusado", async () => {
    const l = await lot(clonazepam, "C3", "app_today() + 200", 5);
    await expect(create(clerk, presc("common", { patient_document: "1", notification_number: "X" }), [
      { product_id: clonazepam, quantity: 1, allocations: [{ lot_id: l, quantity: 1 }] },
    ])).rejects.toThrow(/incompatível/);
  });

  it("receita de antimicrobiano vence em 10 dias", async () => {
    const l = await lot(amoxicilina, "A1", "app_today() + 200", 5);
    const old = new Date(Date.now() - 12 * 86_400_000).toISOString().slice(0, 10);
    await expect(create(clerk, presc("antimicrobial", { prescribed_on: old }), [
      { product_id: amoxicilina, quantity: 1, prolonged_use: false, allocations: [{ lot_id: l, quantity: 1 }] },
    ])).rejects.toThrow(/Receita vencida/);
  });

  it("GLP-1 aceita receita comum retida; produto livre é recusado (vai pelo Balcão)", async () => {
    const g = await lot(ozempic, "G1", "app_today() + 200", 3);
    const { r } = await create(clerk, presc("common"), [{ product_id: ozempic, quantity: 1, allocations: [{ lot_id: g, quantity: 1 }] }]);
    expect(r.dispensation.status).toBe("pending");
    const d = await lot(dipirona, "D1", "app_today() + 200", 3);
    await expect(create(clerk, presc("common"), [{ product_id: dipirona, quantity: 1, allocations: [{ lot_id: d, quantity: 1 }] }]))
      .rejects.toThrow(/Balcão/);
  });

  it("cancelar só pendente; finalizada não reabre", async () => {
    const l = await lot(amoxicilina, "A2", "app_today() + 200", 5);
    const { r } = await create(clerk, presc("antimicrobial"), [{ product_id: amoxicilina, quantity: 1, prolonged_use: false, allocations: [{ lot_id: l, quantity: 1 }] }]);
    await asUser(db, clerk, () => db.query("select cancel_dispensation($1)", [r.dispensation.id]));
    await expect(asUser(db, clerk, () => db.query("select cancel_dispensation($1)", [r.dispensation.id]))).rejects.toThrow(/pendente/);
    await expect(asUser(db, rt, () => db.query("select finalize_dispensation($1)", [r.dispensation.id]))).rejects.toThrow(/não está pendente/);
  });
});

describe("v_dispensation_rows", () => {
  it("lista com itens agregados, pendente primeiro, busca sem acento e sem CPF", async () => {
    const rows = await asUser(db, rt, () =>
      db.query<Record<string, unknown>>("select * from v_dispensation_rows order by pending_first desc, created_at desc"),
    );
    expect(rows.rows.length).toBeGreaterThan(0);
    const cols = Object.keys(rows.rows[0]!);
    expect(cols).not.toContain("patient_document");
    expect(rows.rows[0]!.pending_first).toBe(true);
    const hit = rows.rows.find((r) => String(r.search_text).includes("joao lima"));
    expect(hit).toBeTruthy();
    expect(Array.isArray(hit!.items)).toBe(true);
    const asKeeper = await asUser(db, keeper, () => one<{ n: number }>("select count(*)::int as n from v_dispensation_rows"));
    expect(asKeeper.n).toBe(0);
  });
});

describe("modelo SNGPC (ADR-020)", () => {
  it("controlado sem dados do comprador é recusado", async () => {
    const l = await lot(clonazepam, "S1", "app_today() + 200", 5);
    await expect(create(clerk, presc("notification_b", { patient_document: "52998224725", notification_number: "B9", buyer_document_type: null }), [
      { product_id: clonazepam, quantity: 1, allocations: [{ lot_id: l, quantity: 1 }] },
    ])).rejects.toThrow(/dados do comprador/);
  });

  it("antimicrobiano exige uso prolongado informado e idade/sexo do paciente", async () => {
    const l = await lot(amoxicilina, "S2", "app_today() + 200", 5);
    await expect(create(clerk, presc("antimicrobial"), [
      { product_id: amoxicilina, quantity: 1, allocations: [{ lot_id: l, quantity: 1 }] },
    ])).rejects.toThrow(/uso .* prolongado/);
    await expect(create(clerk, presc("antimicrobial", { patient_age: null, patient_age_unit: null }), [
      { product_id: amoxicilina, quantity: 1, prolonged_use: true, allocations: [{ lot_id: l, quantity: 1 }] },
    ])).rejects.toThrow(/idade e sexo/);
  });

  it("controlado de uso humano não aceita COREN; uso veterinário exige CRMV", async () => {
    const l = await lot(clonazepam, "S3", "app_today() + 200", 5);
    const line = [{ product_id: clonazepam, quantity: 1, allocations: [{ lot_id: l, quantity: 1 }] }];
    await expect(create(clerk, presc("notification_b", { patient_document: "52998224725", notification_number: "B8", prescriber_council: "COREN" }), line))
      .rejects.toThrow(/CRM, CRO, CRF ou RMS/);
    await expect(create(clerk, presc("notification_b", { patient_document: "52998224725", notification_number: "B7", usage: "veterinary" }), line))
      .rejects.toThrow(/CRMV/);
  });

  it("controlado ganha sngpc_unit = caixa por padrão; perda exige motivo oficial", async () => {
    const u = await one<{ u: string }>("select sngpc_unit as u from products where id = $1", [clonazepam]);
    expect(u.u).toBe("box");
    const l = await lot(clonazepam, "S4", "app_today() + 200", 5);
    const mov = (code: number | null) => JSON.stringify([{ lot_id: l, product_id: clonazepam, type: "loss", quantity: -1, reason: "quebra", loss_reason_code: code }]);
    await expect(asUser(db, rt, () => db.query("select * from register_movements($1::jsonb)", [mov(null)]))).rejects.toThrow(/motivo oficial/);
    await asUser(db, rt, () => db.query("select * from register_movements($1::jsonb)", [mov(2)]));
  });
});
