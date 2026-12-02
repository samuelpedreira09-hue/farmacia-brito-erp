"use server";

import {
  generateSngpcInventoryInput, generateSngpcMovementInput, getSngpcXmlInput, listSngpcExportsInput,
  updateSngpcSettingsInput, updateSngpcStatusInput, type AppRole, type GenerateSngpcOutput,
  type GetSngpcXmlOutput, type ListSngpcExportsOutput, type SngpcExportRow, type SngpcSettingsOutput,
} from "@/lib/contracts";
import { z } from "zod";
import { likePattern, readPage, stableSort } from "../page-query";
import { buildInventory } from "../sngpc/build-inventory";
import { buildMovement } from "../sngpc/build-movement";
import { zipSngpc } from "../sngpc/encode";
import {
  countGlp1Movements, exportColumns, loadInventory, loadMovements, loadSettings, loadUsedDocumentTypes, saveExport,
  settingsColumns, sngpcClient, type SngpcDb,
} from "../sngpc/repository";
import type { BuiltSngpc, SngpcPeriod, SngpcSettings } from "../sngpc/types";
import { documentCode, documentCodeIssue, SngpcValidationError, validateHeader } from "../sngpc/xml";
import { ActionError, requireAdmin, required, runAction, unwrap } from "./run-action";

const sortKeys = new Set(exportColumns.split(","));

function requireExportRole(role: AppRole) {
  if (role !== "admin" && role !== "pharmacist") throw new ActionError("FORBIDDEN");
}

function validateBuild<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof SngpcValidationError) throw new ActionError("BUSINESS_RULE", error.message);
    throw error;
  }
}

function zipBase64(filename: string, xml: string) {
  return validateBuild(() => Buffer.from(zipSngpc(filename, xml)).toString("base64"));
}

async function generate(db: SngpcDb, kind: SngpcExportRow["kind"], period: SngpcPeriod, result: BuiltSngpc): Promise<GenerateSngpcOutput> {
  const filename = kind === "movement" ? `sngpc-movimentacao-${period.from}-${period.to}` : `sngpc-inventario-${period.from}`;
  const { xml, count, warnings } = result;
  const zip_base64 = zipBase64(filename, xml);
  const saved = await saveExport(db, {
    kind, period_from: period.from, period_to: period.to, filename, xml, movements: count,
  });
  return { export: saved, xml, warnings, zip_base64 };
}

export async function generateSngpcMovement(input: unknown) {
  return runAction(generateSngpcMovementInput, input, async (db, period, role) => {
    requireExportRole(role);
    const client = sngpcClient(db);
    const [settings, rows, glp1] = await Promise.all([
      loadSettings(client), loadMovements(client, period), countGlp1Movements(client, period),
    ]);
    const result = validateBuild(() => buildMovement(rows, settings, period));
    if (glp1) result.warnings.push(`Movimentos de GLP-1 fora do SNGPC: ${glp1}.`);
    return generate(client, "movement", period, result);
  });
}

export async function generateSngpcInventory(input: unknown) {
  return runAction(generateSngpcInventoryInput, input, async (db, { date }, role) => {
    requireExportRole(role);
    const client = sngpcClient(db);
    const [settings, rows] = await Promise.all([loadSettings(client), loadInventory(client, date)]);
    const result = validateBuild(() => buildInventory(rows, settings, date));
    return generate(client, "inventory", { from: date, to: date }, result);
  });
}

export async function listSngpcExports(input: unknown) {
  return runAction(listSngpcExportsInput, input, async (db, data, role): Promise<ListSngpcExportsOutput> => {
    requireExportRole(role);
    const query = sngpcClient(db).from("sngpc_exports").select(exportColumns, { count: "exact" });
    if (data.kind) query.eq("kind", data.kind);
    if (data.q) query.ilike("filename", likePattern(data.q));
    const sort = stableSort(data, sortKeys, [{ id: "created_at", desc: true }], { id: "id", desc: true });
    for (const { id, desc } of sort) query.order(id, { ascending: !desc });
    return readPage(data, (from, to) => query.range(from, to));
  });
}

export async function getSngpcXml(input: unknown) {
  return runAction(getSngpcXmlInput, input, async (db, { id }, role): Promise<GetSngpcXmlOutput> => {
    requireExportRole(role);
    const query = sngpcClient(db).from("sngpc_exports").select("filename,xml").eq("id", id).maybeSingle();
    const { filename, xml } = required(await unwrap(query));
    return { filename, xml, zip_base64: zipBase64(filename, xml) };
  });
}

export async function updateSngpcStatus(input: unknown) {
  return runAction(updateSngpcStatusInput, input, async (db, { id, status, notes }, role): Promise<SngpcExportRow> => {
    requireExportRole(role);
    const exports = sngpcClient(db).from("sngpc_exports");
    const current = required(await unwrap(exports.select(exportColumns).eq("id", id).maybeSingle()));
    const allowed = current.status === status || (current.status === "generated" && status === "sent")
      || (current.status === "sent" && (status === "accepted" || status === "rejected"));
    if (!allowed) throw new ActionError("BUSINESS_RULE", "Esta alteração de status da exportação não é permitida.");
    if (current.status === status && notes === undefined) return current;

    const updated = await unwrap(exports.update({ status, notes }).eq("id", id)
      .eq("status", current.status).select(exportColumns).maybeSingle());
    if (!updated) throw new ActionError("CONFLICT", "O status da exportação foi alterado. Atualize a lista e tente novamente.");
    return updated;
  });
}

async function settingsOutput(client: SngpcDb, settings: SngpcSettings): Promise<SngpcSettingsOutput> {
  const documentTypes = await loadUsedDocumentTypes(client);
  const missing = [...validateHeader(settings)];
  for (const type of [...documentTypes].sort()) {
    if (documentCode(type, settings) === null) missing.push(documentCodeIssue(type));
  }
  return {
    pharmacy_cnpj: settings.pharmacy_cnpj,
    transmitter_cpf: settings.sngpc_transmitter_cpf,
    document_codes: settings.sngpc_document_codes ?? {},
    missing,
  };
}

export async function updateSngpcSettings(input: unknown) {
  return runAction(updateSngpcSettingsInput, input, async (db, { transmitter_cpf, document_codes }, role) => {
    requireAdmin(role);
    const client = sngpcClient(db);
    const patch: Partial<SngpcSettings> = {};
    if (transmitter_cpf !== undefined) patch.sngpc_transmitter_cpf = transmitter_cpf;
    if (document_codes !== undefined) patch.sngpc_document_codes = document_codes;
    const settings = Object.keys(patch).length
      ? required(await unwrap(client.from("settings").update(patch).eq("id", true).select(settingsColumns).single()))
      : await loadSettings(client);
    return settingsOutput(client, settings);
  });
}

export async function getSngpcSettings(input: unknown = {}) {
  return runAction(z.object({}), input, async (db, _, role): Promise<SngpcSettingsOutput> => {
    requireExportRole(role);
    const client = sngpcClient(db);
    return settingsOutput(client, await loadSettings(client));
  });
}
