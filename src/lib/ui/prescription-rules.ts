/**
 * Regras de receita para a UI orientar o atendente. Espelham as funções do banco (ADR-019):
 * public.required_prescription_kinds e public.prescription_validity_days. O banco revalida tudo.
 */
import { addDaysIsoUtc } from "./date-math";
import type { ControlledList, PrescriptionKind, ProductClass } from "@/lib/contracts";

export const PRESCRIPTION_CLASSES: ProductClass[] = ["controlled", "antimicrobial", "glp1"];

/** Tipos aceitos para o produto; null = não exige receita retida (venda pelo Balcão). */
export function requiredKinds(classification: ProductClass, list: ControlledList | null): PrescriptionKind[] | null {
  if (classification === "controlled" && list && ["A1", "A2", "A3"].includes(list)) return ["notification_a"];
  if (classification === "controlled" && list && ["B1", "B2"].includes(list)) return ["notification_b"];
  if (classification === "controlled") return ["special_control"];
  if (classification === "antimicrobial") return ["antimicrobial", "special_control"];
  if (classification === "glp1") return ["special_control", "common"];
  return null;
}

export interface RuleItem {
  classification: ProductClass;
  controlled_list: ControlledList | null;
}

/** Interseção dos tipos aceitos por todos os itens (a receita é uma só para a dispensação). */
export function allowedKinds(items: RuleItem[]): PrescriptionKind[] {
  let acc: PrescriptionKind[] | null = null;
  for (const item of items) {
    const kinds = requiredKinds(item.classification, item.controlled_list) ?? [];
    acc = acc === null ? kinds : acc.filter((k) => kinds.includes(k));
  }
  return acc ?? [];
}

/** Listas A e B exigem CPF do paciente e o número da notificação. */
export function needsNotification(items: RuleItem[]): boolean {
  return items.some((i) => i.classification === "controlled" && !!i.controlled_list && ["A1", "A2", "A3", "B1", "B2"].includes(i.controlled_list));
}

export function validityDays(kind: PrescriptionKind): number {
  return kind === "antimicrobial" ? 10 : 30;
}

/** Último dia em que a receita ainda vale (emissão + validade). */
export function validUntil(prescribedOn: string, kind: PrescriptionKind): string {
  return addDaysIsoUtc(prescribedOn, validityDays(kind));
}
