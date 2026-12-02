import { describe, expect, it } from "vitest";
import { buildMovement } from "@/server/sngpc/build-movement";
import { buildInventory } from "@/server/sngpc/build-inventory";
import type { MovementRow, SngpcSettings } from "@/server/sngpc/types";

const settings: SngpcSettings = {
  pharmacy_cnpj: "00123456000102", sngpc_transmitter_cpf: "01234567890", sngpc_document_codes: { rg: "2" },
};
const period = { from: "2026-12-01", to: "2026-12-07" };
const entry: MovementRow = {
  movement_id: 1, occurred_on: "2026-12-02", type: "entry", quantity: 3,
  reverses_movement_id: null, loss_reason_code: null,
  product_id: "produto", product_name: "Controlado", anvisa_registry: "1000000000001",
  classification: "controlled", sngpc_unit: "box", lot_number: "L<&>",
  invoice_number: "42", invoice_issued_on: "2026-12-02", supplier_cnpj: "11222333000181",
  dispensation_id: null, prolonged_use: null, prescription_kind: null, notification_number: null,
  prescribed_on: null, usage: null, prescriber_name: null, prescriber_council: null,
  prescriber_number: null, prescriber_uf: null, patient_name: null, patient_age: null, patient_age_unit: null,
  patient_sex: null, buyer_name: null, buyer_document: null, buyer_document_type: null,
  buyer_document_issuer: null, buyer_document_uf: null,
};
const sale: MovementRow = {
  ...entry, movement_id: 2, type: "sale", dispensation_id: "receita", prescription_kind: "notification_b",
  notification_number: "B2", prescribed_on: "2026-12-01", usage: "human",
  prescriber_name: "João & Ana", prescriber_council: "CRM", prescriber_number: "123", prescriber_uf: "BA",
  buyer_name: "Maria", buyer_document: "0020", buyer_document_type: "rg", buyer_document_issuer: "SSP", buyer_document_uf: "BA",
};
const antimicrobial: MovementRow = {
  ...sale, classification: "antimicrobial", prescription_kind: "antimicrobial", notification_number: null,
  patient_name: "João", patient_age: 0, patient_age_unit: "months", patient_sex: "M",
  prolonged_use: false, sngpc_unit: "bottle",
};

describe("XML de movimentação", () => {
  it("agrupa itens da mesma NF, escapa XML e usa a data local da emissão", () => {
    const result = buildMovement([entry, { ...entry, movement_id: 3, lot_number: "B" }], settings, period);
    expect(result.count).toBe(2);
    expect(result.xml).toContain('<mensagemSNGPC xmlns="urn:sngpc-schema">');
    expect(result.xml.match(/<notaFiscalEntradaMedicamento>/g)).toHaveLength(1);
    expect(result.xml).toContain("<tipoOperacaoNotaFiscal>1</tipoOperacaoNotaFiscal>");
    expect(result.xml).toContain("<dataNotaFiscal>2026-12-02</dataNotaFiscal>");
    expect(result.xml).toContain("<numeroLoteMedicamento>L&lt;&amp;&gt;</numeroLoteMedicamento>");
    expect(result.xml).toContain("<classeTerapeutica>2</classeTerapeutica>");
  });

  it("agrupa por dispensação e exporta a receita B com comprador, sem uso prolongado", () => {
    const { xml } = buildMovement([sale, { ...sale, movement_id: 3 }], settings, period);
    expect(xml.match(/<saidaMedicamentoVendaAoConsumidor>/g)).toHaveLength(1);
    expect(xml).toContain("<tipoReceituarioMedicamento>2</tipoReceituarioMedicamento>");
    expect(xml).toContain("<nomePrescritor>João &amp; Ana</nomePrescritor>");
    expect(xml).toContain("<tipoDocumento>2</tipoDocumento><numeroDocumento>0020</numeroDocumento>");
    expect(xml).not.toContain("<usoProlongado>");
  });

  it("exporta o paciente do antimicrobiano, inclusive idade zero e uso prolongado N", () => {
    const result = buildMovement([antimicrobial], settings, period);
    expect(result.xml).toContain("<pacienteMedicamento><nome>João</nome><idade>0</idade><unidadeIdade>2</unidadeIdade><sexo>1</sexo>");
    expect(result.xml).toContain("<usoProlongado>N</usoProlongado>");
    expect(result.xml).toContain("<unidadeMedidaMedicamento>2</unidadeMedidaMedicamento>");
    expect(result.xml).not.toContain("<compradorMedicamento>");
  });

  it("agrupa perda por motivo e data e converte vencimento para 3", () => {
    const result = buildMovement([
      { ...entry, type: "loss", loss_reason_code: 2 },
      { ...entry, movement_id: 2, type: "expiry" },
      { ...entry, movement_id: 3, type: "loss", loss_reason_code: 3 },
    ], settings, period);
    expect(result.xml.match(/<saidaMedicamentoPerda>/g)).toHaveLength(2);
    expect(result.xml).toContain("<motivoPerdaMedicamento>2</motivoPerdaMedicamento>");
    expect(result.xml).toContain("<motivoPerdaMedicamento>3</motivoPerdaMedicamento>");
  });

  it("anula o par no período e avisa sobre estorno externo, inventário e GLP-1", () => {
    const result = buildMovement([
      sale,
      { ...sale, movement_id: 3, reverses_movement_id: sale.movement_id },
      { ...sale, movement_id: 4, reverses_movement_id: 99 },
      { ...entry, movement_id: 5, type: "inventory", anvisa_registry: null },
      { ...entry, movement_id: 6, classification: "glp1", sngpc_unit: null },
    ], settings, period);
    expect(result.count).toBe(0);
    expect(result.xml).not.toContain("<medicamentoVenda>");
    expect(result.warnings.join(" ")).toMatch(/estorno.*99.*inventário.*GLP-1/i);
  });

  it("reporta em conjunto CNPJ, CPF, registro ANVISA e código de documento ausentes", () => {
    expect(() => buildMovement([{ ...sale, anvisa_registry: null }], {
      pharmacy_cnpj: null, sngpc_transmitter_cpf: null, sngpc_document_codes: {},
    }, period)).toThrow(/(?=.*CNPJ)(?=.*CPF)(?=.*registro ANVISA)(?=.*código de documento RG)/i);
  });
});

it("gera o inventário com saldo positivo por lote, na data informada", () => {
  const result = buildInventory([
    { ...entry, balance: 4 }, { ...entry, lot_number: "zerado", balance: 0 },
    { ...entry, classification: "glp1", lot_number: "GLP", balance: 7 },
  ], settings, "2026-12-03");
  expect(result.count).toBe(1);
  expect(result.xml).toContain('<mensagemSNGPCInventario xmlns="urn:sngpc-schema">');
  expect(result.xml).toContain("<data>2026-12-03</data>");
  expect(result.xml).toContain("<quantidadeMedicamento>4</quantidadeMedicamento>");
  expect(result.xml).not.toContain("zerado");
  expect(result.xml).not.toContain("<numeroLoteMedicamento>GLP</numeroLoteMedicamento>");
});
