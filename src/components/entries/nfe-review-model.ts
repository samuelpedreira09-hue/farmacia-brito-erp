/**
 * Estado e validação da conferência da NF-e (puro, testável sem DOM).
 * Cada item precisa de uma decisão (produto existente OU novo) + lote + validade + fator de embalagem.
 */
import {
  confirmNfeInput,
  nfeNewProductSchema,
  type ConfirmNfeInput,
  type ControlledList,
  type NfeDraft,
  type NfeItemSuggestion,
  type ProductClass,
} from "@/lib/contracts";
import { isoToBR, parseDateField } from "@/lib/ui/date-input";
import { parseIntegerBR, parseMoneyBR } from "@/lib/ui/parse-number";

export type PickedProduct = NonNullable<NfeItemSuggestion["suggested_product"]>;

export interface NewProductDraft {
  name: string;
  ean: string;
  active_ingredient: string;
  presentation: string;
  manufacturer_id: string;
  classification: ProductClass;
  controlled_list: ControlledList | "";
  sale_price: string;
  pmc: string;
  ncm: string;
  anvisa_registry: string;
}

export type Decision = { kind: "existing"; product: PickedProduct; match: "ean" | "name" | "manual" } | { kind: "new"; draft: NewProductDraft } | null;

export interface ItemState {
  item_id: string;
  decision: Decision;
  lot_number: string;
  expires_on: string; // dd/MM/aaaa
  manufactured_on: string; // dd/MM/aaaa
  units_per_package: string;
}

export type ItemErrors = Partial<Record<"decision" | "lot_number" | "expires_on" | "manufactured_on" | "units_per_package" | `new.${keyof NewProductDraft}`, string>>;

export const UNITS_MESSAGE = "Unidades por embalagem: inteiro de 1 a 10.000";

export function initialItemState(s: NfeItemSuggestion): ItemState {
  return {
    item_id: s.item.id,
    decision: s.suggested_product ? { kind: "existing", product: s.suggested_product, match: s.match ?? "name" } : null,
    lot_number: s.item.lot_number ?? "",
    expires_on: isoToBR(s.item.expires_on),
    manufactured_on: isoToBR(s.item.manufactured_on),
    units_per_package: String(s.item.units_per_package),
  };
}

export function newProductDraftFrom(s: NfeItemSuggestion): NewProductDraft {
  return {
    name: s.item.description.slice(0, 120),
    ean: s.item.ean ?? "",
    active_ingredient: "",
    presentation: "",
    manufacturer_id: "",
    classification: "free",
    controlled_list: "",
    sale_price: "",
    pmc: s.item.pmc !== null ? s.item.pmc.toFixed(2).replace(".", ",") : "",
    ncm: s.item.ncm ?? "",
    anvisa_registry: s.item.anvisa_registry ?? "",
  };
}

/** Fator válido (1–10.000) ou null. */
export function parseUnits(raw: string): number | null {
  const r = parseIntegerBR(raw);
  return r.ok && r.value !== undefined && r.value >= 1 && r.value <= 10_000 ? r.value : null;
}

/** Total que entra no estoque: quantidade da nota × unidades por embalagem (ADR-018). */
export function totalUnits(quantity: number, unitsRaw: string): number | null {
  const units = parseUnits(unitsRaw);
  return units === null ? null : quantity * units;
}

type ConfirmItem = ConfirmNfeInput["items"][number];

/** Valida um item e devolve erros pt-BR + o payload do confirm quando válido. */
export function validateItem(state: ItemState): { errors: ItemErrors; payload: ConfirmItem | null } {
  const errors: ItemErrors = {};
  const expires = parseDateField(state.expires_on);
  const manufactured = parseDateField(state.manufactured_on);
  const units = parseUnits(state.units_per_package);

  if (!state.decision) errors.decision = "Escolha um produto existente ou cadastre um novo";
  if (!state.lot_number.trim()) errors.lot_number = "Informe o lote";
  else if (state.lot_number.trim().length > 40) errors.lot_number = "Lote com no máximo 40 caracteres";
  if (!expires.ok) errors.expires_on = expires.message;
  else if (!expires.value) errors.expires_on = "Informe a validade";
  if (!manufactured.ok) errors.manufactured_on = manufactured.message;
  else if (manufactured.value && expires.ok && expires.value && manufactured.value > expires.value) {
    errors.manufactured_on = "Fabricação deve ser anterior à validade";
  }
  if (units === null) errors.units_per_package = UNITS_MESSAGE;

  let newProduct: ConfirmItem["new_product"];
  if (state.decision?.kind === "new") {
    const d = state.decision.draft;
    const sale = parseMoneyBR(d.sale_price);
    const pmc = parseMoneyBR(d.pmc);
    if (!sale.ok) errors["new.sale_price"] = sale.message;
    if (!pmc.ok) errors["new.pmc"] = pmc.message;
    if (d.classification === "controlled" && !d.controlled_list) errors["new.controlled_list"] = "Controlado exige a lista da Portaria 344/98";
    if (sale.ok && pmc.ok && sale.value !== undefined && pmc.value !== undefined && sale.value > pmc.value) {
      errors["new.sale_price"] = "Preço de venda não pode passar do PMC";
    }
    const parsed = nfeNewProductSchema.safeParse({
      name: d.name,
      ean: d.ean.trim() || undefined,
      active_ingredient: d.active_ingredient.trim() || undefined,
      presentation: d.presentation.trim() || undefined,
      manufacturer_id: d.manufacturer_id || undefined,
      ncm: d.ncm.trim() || undefined,
      anvisa_registry: d.anvisa_registry.trim() || undefined,
      classification: d.classification,
      controlled_list: d.classification === "controlled" ? d.controlled_list || undefined : undefined,
      sale_price: sale.ok ? sale.value : undefined,
      pmc: pmc.ok ? pmc.value : undefined,
    });
    if (parsed.success) newProduct = parsed.data;
    else {
      for (const issue of parsed.error.issues) {
        const key = `new.${String(issue.path[0])}` as keyof ItemErrors;
        errors[key] ??= key === "new.name" ? "Informe o nome (mínimo 2 caracteres)" : key === "new.ean" ? "Código de barras inválido" : key === "new.ncm" ? "NCM deve ter 8 dígitos" : key === "new.anvisa_registry" ? "Registro ANVISA deve ter de 9 a 13 dígitos" : issue.message;
      }
    }
  }

  if (Object.keys(errors).length > 0) return { errors, payload: null };
  const candidate = {
    item_id: state.item_id,
    product_id: state.decision?.kind === "existing" ? state.decision.product.id : undefined,
    new_product: state.decision?.kind === "new" ? newProduct : undefined,
    lot_number: state.lot_number.trim(),
    expires_on: expires.ok ? expires.value : undefined,
    manufactured_on: manufactured.ok ? manufactured.value : undefined,
    units_per_package: units ?? undefined,
  };
  return { errors, payload: candidate as ConfirmItem };
}

/** Payload completo do nfe.confirm, ou null se algum item ainda não está pronto. */
export function buildConfirmPayload(draft: NfeDraft, items: ItemState[]): ConfirmNfeInput | null {
  const payloads = items.map((s) => validateItem(s).payload);
  if (payloads.some((p) => p === null)) return null;
  const parsed = confirmNfeInput.safeParse({ import_id: draft.import.id, items: payloads });
  return parsed.success ? parsed.data : null;
}
