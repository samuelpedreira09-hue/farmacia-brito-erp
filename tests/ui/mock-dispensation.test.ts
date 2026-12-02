import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MOCK_PRODUCTS } from "@/lib/ui/mocks/products";
import { resetMockDb, lotBalance } from "@/lib/ui/mocks/store";
import { setMockRole } from "@/lib/ui/mocks/actions";
import {
  mockCancelDispensation,
  mockCreateDispensation,
  mockFinalizeDispensation,
  mockListDispensations,
  resetMockDispensations,
} from "@/lib/ui/mocks/dispensation";

const TODAY = "2026-12-01";
const RIVOTRIL = MOCK_PRODUCTS.find((p) => p.name.startsWith("Rivotril"))!;
const DIPIRONA = MOCK_PRODUCTS.find((p) => p.name.startsWith("Dipirona"))!;
const base = {
  kind: "notification_b" as const,
  prescriber_name: "Ana Souza",
  prescriber_council: "CRM" as const,
  prescriber_number: "12345",
  prescriber_uf: "BA",
  patient_name: "Maria da Silva",
  prescribed_on: TODAY,
};

beforeEach(() => {
  resetMockDb(TODAY);
  resetMockDispensations();
  setMockRole("clerk");
});
afterEach(() => setMockRole("admin"));

describe("mocks dispensation.* (mesmas regras do ADR-019)", () => {
  it("lista B sem CPF/notificação, livre e data futura são recusados", async () => {
    const items = [{ product_id: RIVOTRIL.id, quantity: 1 }];
    expect(await mockCreateDispensation({ prescription: base, items })).toMatchObject({ ok: false, error: { message: "Listas A e B exigem documento do paciente e número da notificação." } });
    expect(await mockCreateDispensation({ prescription: { ...base, kind: "common" }, items: [{ product_id: DIPIRONA.id, quantity: 1 }] })).toMatchObject({ ok: false, error: { message: `${DIPIRONA.name} não exige receita retida: venda pelo Balcão.` } });
    expect(await mockCreateDispensation({ prescription: { ...base, prescribed_on: "2026-12-02" }, items })).toMatchObject({ ok: false, error: { message: "A data da receita não pode ser futura." } });
    expect(await mockCreateDispensation({ prescription: { ...base, kind: "special_control" }, items })).toMatchObject({ ok: false, error: { message: expect.stringContaining("Tipo de receita incompatível") } });
  });

  it("cria pendente (sem baixar estoque); só o RT finaliza e aí baixa por lote", async () => {
    const created = await mockCreateDispensation({
      prescription: {
        ...base,
        patient_document: "52998224725",
        notification_number: "BA-1",
        buyer_name: "João da Silva",
        buyer_document: "1234567",
        buyer_document_type: "rg",
        buyer_document_issuer: "SSP",
        buyer_document_uf: "BA",
      },
      items: [{ product_id: RIVOTRIL.id, quantity: 2 }],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const lotId = created.data.items[0]!.lot_id;
    const db = (await import("@/lib/ui/mocks/store")).getMockDb();
    const before = lotBalance(db, lotId);

    const list = await mockListDispensations({ page: 1, pageSize: 10, sort: [] });
    expect(list.ok && list.data.rows[0]?.status).toBe("pending");

    expect(await mockFinalizeDispensation({ dispensation_id: created.data.dispensation.id })).toMatchObject({ ok: false, error: { code: "RT_REQUIRED" } });
    expect(lotBalance(db, lotId)).toBe(before);

    setMockRole("pharmacist");
    const fin = await mockFinalizeDispensation({ dispensation_id: created.data.dispensation.id });
    expect(fin.ok).toBe(true);
    expect(lotBalance(db, lotId)).toBe(before - 2);
    expect(await mockCancelDispensation({ dispensation_id: created.data.dispensation.id })).toMatchObject({ ok: false, error: { message: "Só é possível cancelar uma dispensação pendente." } });
  });
});
