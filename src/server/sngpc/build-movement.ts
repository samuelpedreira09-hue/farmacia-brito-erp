import type { BuiltSngpc, MovementRow, SngpcPeriod, SngpcSettings } from "./types";
import { block, checkIssues, documentCode, documentCodeIssue, documentXml, isSngpcProduct, itemContent, tag, therapeuticClass, validateHeader, validateItem } from "./xml";

const prescriptionCodes = {
  special_control: 1, notification_b: 2, notification_special: 3, notification_a: 4, antimicrobial: 5, common: null,
} as const;
function validateSale(row: MovementRow, settings: SngpcSettings, issues: Set<string>) {
  const context = `no movimento ${row.movement_id}`;
  if (!row.dispensation_id || !row.prescription_kind || !prescriptionCodes[row.prescription_kind] || !row.prescribed_on
      || !row.usage || !row.prescriber_name || !row.prescriber_number || !row.prescriber_council || !row.prescriber_uf) {
    issues.add(`receita e prescritor completos ${context}`);
  }
  if ((row.prescription_kind === "notification_a" || row.prescription_kind === "notification_b") && !row.notification_number) {
    issues.add(`número da notificação ${context}`);
  }
  if (row.quantity > 999) issues.add(`quantidade de venda de até 999 ${context}`);

  if (row.classification === "controlled") {
    if (!row.buyer_name || !row.buyer_document || !row.buyer_document_type || !row.buyer_document_issuer || !row.buyer_document_uf) {
      issues.add(`dados completos do comprador ${context}`);
    }
    if (row.buyer_document_type && documentCode(row.buyer_document_type, settings) === null) {
      issues.add(documentCodeIssue(row.buyer_document_type));
    }
  } else if (!row.patient_name || row.patient_age === null || !row.patient_age_unit || !row.patient_sex || row.prolonged_use === null) {
    issues.add(`dados do paciente e uso prolongado ${context}`);
  }
}

function addGroup(groups: Map<string, MovementRow[]>, key: string, row: MovementRow) {
  const group = groups.get(key);
  if (group) group.push(row);
  else groups.set(key, [row]);
}

function entryXml(rows: MovementRow[], settings: SngpcSettings) {
  const row = rows[0];
  const nf = block("notaFiscalEntradaMedicamento",
    tag("numeroNotaFiscal", row.invoice_number) + tag("tipoOperacaoNotaFiscal", 1)
    + tag("dataNotaFiscal", row.invoice_issued_on)
    + tag("cnpjOrigem", row.supplier_cnpj) + tag("cnpjDestino", settings.pharmacy_cnpj),
  );
  const items = rows.map((item) => block("medicamentoEntrada", therapeuticClass(item) + itemContent(item, item.quantity)));
  return block("entradaMedicamentos", nf + items.join("") + tag("dataRecebimentoMedicamento", row.occurred_on));
}

function saleXml(rows: MovementRow[], settings: SngpcSettings) {
  const row = rows[0];
  const prescriber = block("prescritorMedicamento", tag("nomePrescritor", row.prescriber_name)
    + tag("numeroRegistroProfissional", row.prescriber_number) + tag("conselhoProfissional", row.prescriber_council)
    + tag("UFConselho", row.prescriber_uf));
  const controlled = rows.find((item) => item.classification === "controlled");
  const buyer = controlled ? block("compradorMedicamento", tag("nomeComprador", controlled.buyer_name)
    + tag("tipoDocumento", documentCode(controlled.buyer_document_type, settings)) + tag("numeroDocumento", controlled.buyer_document)
    + tag("orgaoExpedidor", controlled.buyer_document_issuer) + tag("UFEmissaoDocumento", controlled.buyer_document_uf)) : "";
  const antimicrobial = rows.find((item) => item.classification === "antimicrobial");
  const patient = antimicrobial ? block("pacienteMedicamento", tag("nome", antimicrobial.patient_name)
    + tag("idade", antimicrobial.patient_age) + tag("unidadeIdade", antimicrobial.patient_age_unit === "years" ? 1 : 2)
    + tag("sexo", antimicrobial.patient_sex === "M" ? 1 : 2)) : "";
  const items = rows.map((item) => block("medicamentoVenda",
    (item.classification === "antimicrobial" ? tag("usoProlongado", item.prolonged_use ? "S" : "N") : "")
    + itemContent(item, item.quantity),
  ));
  return block("saidaMedicamentoVendaAoConsumidor",
    tag("tipoReceituarioMedicamento", row.prescription_kind ? prescriptionCodes[row.prescription_kind] : null)
    + tag("numeroNotificacaoMedicamento", row.notification_number) + tag("dataPrescricaoMedicamento", row.prescribed_on)
    + prescriber + tag("usoMedicamento", row.usage === "human" ? 1 : 2) + buyer + patient
    + items.join("") + tag("dataVendaMedicamento", row.occurred_on));
}

function lossReason(row: MovementRow) {
  return row.type === "expiry" ? 3 : row.loss_reason_code;
}

function lossXml(rows: MovementRow[]) {
  const row = rows[0];
  const items = rows.map((item) => block("medicamentoPerda", itemContent(item, item.quantity)));
  return block("saidaMedicamentoPerda", tag("motivoPerdaMedicamento", lossReason(row))
    + items.join("") + tag("dataPerdaMedicamento", row.occurred_on));
}

export function buildMovement(rows: readonly MovementRow[], settings: SngpcSettings, period: SngpcPeriod): BuiltSngpc {
  const issues = validateHeader(settings);
  const warnings: string[] = [];
  const entries = new Map<string, MovementRow[]>();
  const sales = new Map<string, MovementRow[]>();
  const losses = new Map<string, MovementRow[]>();
  const inPeriod = rows.filter((row) => row.occurred_on >= period.from && row.occurred_on <= period.to);
  const ids = new Set(inPeriod.map((row) => row.movement_id));
  const reversed = new Set(inPeriod.map((row) => row.reverses_movement_id));
  let count = 0;

  for (const row of inPeriod) {
    if (row.classification === "glp1") {
      warnings.push(`Movimento ${row.movement_id} de GLP-1 fora do SNGPC.`);
      continue;
    }
    if (!isSngpcProduct(row)) continue;
    if (row.reverses_movement_id !== null) {
      if (!ids.has(row.reverses_movement_id)) {
        warnings.push(`Movimento ${row.movement_id}: estorno do movimento ${row.reverses_movement_id} de outro período. O RT deve tratar manualmente.`);
      }
      continue;
    }
    if (reversed.has(row.movement_id)) continue;

    switch (row.type) {
      case "entry": {
        if (!/^\d+$/.test(row.invoice_number ?? "") || !row.invoice_issued_on || !/^\d{14}$/.test(row.supplier_cnpj ?? "")) {
          issues.add(`número e data da NF de entrada e CNPJ do fornecedor do movimento ${row.movement_id}`);
        }
        const invoice = JSON.stringify([row.supplier_cnpj, row.invoice_number, row.invoice_issued_on, row.occurred_on]);
        addGroup(entries, invoice, row);
        break;
      }
      case "sale":
        validateSale(row, settings, issues);
        addGroup(sales, row.dispensation_id ?? String(row.movement_id), row);
        break;
      case "loss":
      case "expiry": {
        const reason = lossReason(row);
        if (reason === null || !Number.isInteger(reason) || reason < 1 || reason > 9) {
          issues.add(`motivo oficial da perda do movimento ${row.movement_id}`);
        }
        addGroup(losses, `${row.occurred_on}/${reason}`, row);
        break;
      }
      case "adjustment":
      case "inventory":
        warnings.push(`Movimento ${row.movement_id}: ajuste ou inventário fora do XML de movimentação. O saldo entra no XML de inventário.`);
        continue;
      case "transfer":
        warnings.push(`Movimento ${row.movement_id}: transferência sem dados completos da NF correspondente, fora do XML.`);
        continue;
      case "return":
        warnings.push(`Movimento ${row.movement_id}: devolução sem operação correspondente no XML.`);
        continue;
    }
    validateItem(row, row.quantity, issues);
    count++;
  }

  checkIssues(issues);
  const content = [...entries.values()].map((group) => entryXml(group, settings)).join("")
    + [...sales.values()].map((group) => saleXml(group, settings)).join("")
    + [...losses.values()].map(lossXml).join("");
  const xml = documentXml("mensagemSNGPC", settings, tag("dataInicio", period.from) + tag("dataFim", period.to), content);
  return { xml, warnings, count };
}
