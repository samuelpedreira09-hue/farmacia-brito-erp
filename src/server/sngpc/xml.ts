import { BUYER_DOCUMENT_TYPE_LABEL, type BuyerDocumentType } from "@/lib/contracts";
import type { ProductLot, SngpcSettings } from "./types";

const escapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
const units = { box: 1, bottle: 2 } as const;

export class SngpcValidationError extends Error {}

export function documentCode(type: BuyerDocumentType | null, settings: SngpcSettings) {
  const code = type ? settings.sngpc_document_codes?.[type] : undefined;
  return typeof code === "string" && /^\d{1,2}$/.test(code) ? code : null;
}

export function documentCodeIssue(type: BuyerDocumentType) {
  return `código de documento ${BUYER_DOCUMENT_TYPE_LABEL[type]}`;
}

export function tag(name: string, value: string | number | null) {
  if (value === null) return "";
  return `<${name}>${String(value).replace(/[&<>"']/g, (char) => escapes[char])}</${name}>`;
}

export function block(name: string, content: string) {
  return `<${name}>${content}</${name}>`;
}

export function validateHeader(settings: SngpcSettings) {
  const issues = new Set<string>();
  if (!/^\d{14}$/.test(settings.pharmacy_cnpj ?? "")) issues.add("CNPJ da farmácia");
  if (!/^\d{11}$/.test(settings.sngpc_transmitter_cpf ?? "")) issues.add("CPF do transmissor");
  return issues;
}

export function validateItem(row: ProductLot, quantity: number, issues: Set<string>) {
  if (!/^\d{13}$/.test(row.anvisa_registry ?? "")) {
    issues.add(`registro ANVISA de 13 dígitos de ${row.product_name}`);
  }
  if (!row.sngpc_unit || !Object.hasOwn(units, row.sngpc_unit)) issues.add(`unidade SNGPC de ${row.product_name}`);
  if (!row.lot_number.trim()) issues.add(`número de lote de ${row.product_name}`);
  if (!Number.isSafeInteger(quantity) || quantity <= 0) issues.add(`quantidade válida de ${row.product_name}, lote ${row.lot_number}`);
}

export function checkIssues(issues: Set<string>) {
  if (issues.size) {
    throw new SngpcValidationError(`Corrija os dados para exportar o SNGPC. Pendências — ${[...issues].join(", ")}.`);
  }
}

export function itemContent(row: ProductLot, quantity: number) {
  return tag("registroMSMedicamento", row.anvisa_registry)
    + tag("numeroLoteMedicamento", row.lot_number)
    + tag("quantidadeMedicamento", quantity)
    + tag("unidadeMedidaMedicamento", row.sngpc_unit ? units[row.sngpc_unit] : null);
}

export function therapeuticClass(row: ProductLot) {
  return tag("classeTerapeutica", row.classification === "antimicrobial" ? 1 : 2);
}

export function isSngpcProduct(row: ProductLot) {
  return row.classification === "controlled" || row.classification === "antimicrobial";
}

export function documentXml(root: "mensagemSNGPC" | "mensagemSNGPCInventario", settings: SngpcSettings, dates: string, items: string) {
  const header = block("cabecalho", tag("cnpjEmissor", settings.pharmacy_cnpj)
    + tag("cpfTransmissor", settings.sngpc_transmitter_cpf) + dates);
  const body = block("corpo", block("medicamentos", items) + "<insumos/>");
  return `<?xml version="1.0" encoding="iso-8859-1"?>\n<${root} xmlns="urn:sngpc-schema">${header}${body}</${root}>\n`;
}
