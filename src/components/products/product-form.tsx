"use client";

import { useId, useState, type ReactNode } from "react";
import { useForm, useWatch, type FieldPath, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Lock } from "lucide-react";
import type { z } from "zod";
import {
  PRODUCT_CLASS_LABEL,
  SNGPC_UNIT_LABEL,
  sngpcUnitSchema,
  controlledListSchema,
  createProductInput,
  productClassSchema,
  type AppRole,
  type Product,
  type UpdateProductInput,
} from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import { ActionError, GENERIC_ERROR_MESSAGE } from "@/lib/ui/action-error";
import { formatMoneyInput, parseIntegerBR, parseMoneyBR } from "@/lib/ui/parse-number";
import { actionQuery } from "@/lib/ui/queries";
import { cn } from "@/lib/utils";

type NumericField = "cost_price" | "sale_price" | "pmc" | "min_stock";
/** Estado do formulário: campos numéricos ficam como texto digitado (pt-BR) e são convertidos no resolver. */
export type ProductFormInput = Omit<z.input<typeof createProductInput>, NumericField> & {
  cost_price?: string;
  sale_price?: string;
  pmc?: string;
  min_stock?: string;
};
export type ProductFormValues = z.output<typeof createProductInput>;

const MONEY_FIELDS = ["cost_price", "sale_price", "pmc"] as const;

/** Converte os textos numéricos (BRL e inteiro) e depois valida com o schema do contrato. */
const contractResolver = zodResolver(createProductInput) as unknown as Resolver<Record<string, unknown>, unknown, ProductFormValues>;
export const productFormResolver: Resolver<ProductFormInput, unknown, ProductFormValues> = async (values, context, options) => {
  const converted: Record<string, unknown> = { ...values };
  const formatErrors: Record<string, { type: string; message: string }> = {};
  for (const field of MONEY_FIELDS) {
    const parsed = parseMoneyBR(values[field]);
    if (parsed.ok) converted[field] = parsed.value;
    else formatErrors[field] = { type: "format", message: parsed.message };
  }
  const minStock = parseIntegerBR(values.min_stock);
  if (minStock.ok) converted.min_stock = minStock.value;
  else formatErrors.min_stock = { type: "format", message: minStock.message };

  const result = await contractResolver(converted, context, options as never);
  if (Object.keys(formatErrors).length === 0) return result;
  return { values: {}, errors: { ...result.errors, ...formatErrors } } as Awaited<ReturnType<Resolver<ProductFormInput, unknown, ProductFormValues>>>;
};

const PRICE_FIELDS = ["cost_price", "sale_price", "pmc"] as const;
const EDITABLE_FIELDS = [
  "ean",
  "name",
  "active_ingredient",
  "manufacturer_id",
  "presentation",
  "anvisa_registry",
  "ncm",
  "classification",
  "controlled_list",
  "cost_price",
  "sale_price",
  "pmc",
  "min_stock",
  "location_aisle",
  "location_shelf",
  "sngpc_unit",
] as const;

/** Só admin/gerente altera preço de produto existente (o banco também barra: P0003 → RT_REQUIRED). */
export function canEditPrices(role: AppRole | undefined, mode: "create" | "edit"): boolean {
  return mode === "create" || role === "admin";
}

/** Valores do cadastro no formato de saída (números), para comparar no PATCH. */
function productToValues(p: Product): Partial<ProductFormValues> {
  const opt = <T,>(v: T | null) => (v === null ? undefined : v);
  return {
    ean: opt(p.ean),
    name: p.name,
    active_ingredient: opt(p.active_ingredient),
    manufacturer_id: opt(p.manufacturer_id),
    presentation: opt(p.presentation),
    anvisa_registry: opt(p.anvisa_registry),
    ncm: opt(p.ncm),
    classification: p.classification,
    controlled_list: opt(p.controlled_list),
    cost_price: opt(p.cost_price),
    sale_price: opt(p.sale_price),
    pmc: opt(p.pmc),
    min_stock: p.min_stock,
    location_aisle: opt(p.location_aisle),
    location_shelf: opt(p.location_shelf),
    // O banco preenche "caixa" em controlado/antimicrobiano sem unidade (trigger): nulo = caixa, sem diff falso.
    sngpc_unit: p.sngpc_unit ?? (p.classification === "controlled" || p.classification === "antimicrobial" ? "box" : undefined),
  };
}

export function productToFormValues(p: Product): ProductFormInput {
  const v = productToValues(p);
  return {
    ...v,
    cost_price: formatMoneyInput(p.cost_price),
    sale_price: formatMoneyInput(p.sale_price),
    pmc: formatMoneyInput(p.pmc),
    min_stock: String(p.min_stock),
  } as ProductFormInput;
}

/**
 * PATCH de products.update: só campos alterados. Sem permissão de preço, preços nunca vão no patch.
 * Saiu de "controlado" → controlled_list: null (limpa a lista); classification vai junto da lista.
 */
export function buildUpdatePatch(
  original: Product,
  values: ProductFormValues,
  active: boolean,
  allowPrices: boolean,
): UpdateProductInput {
  const before = productToValues(original);
  const patch: Record<string, unknown> = { id: original.id };
  for (const field of EDITABLE_FIELDS) {
    if (!allowPrices && (PRICE_FIELDS as readonly string[]).includes(field)) continue;
    const next = values[field];
    if (next !== before[field]) patch[field] = next === undefined ? (field === "controlled_list" ? null : undefined) : next;
  }
  if ("classification" in patch || "controlled_list" in patch) {
    patch.classification = values.classification;
    patch.controlled_list = values.controlled_list ?? null;
  }
  for (const key of Object.keys(patch)) if (patch[key] === undefined) delete patch[key];
  if (active !== original.active) patch.active = active;
  return patch as UpdateProductInput;
}

const inputClass =
  "block h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground";

const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export interface ProductFormProps {
  mode: "create" | "edit";
  product?: Product;
  role?: AppRole;
  /** Envia ao servidor. Lança ActionError (com fieldErrors) em falha. */
  onSubmit: (values: ProductFormValues, active: boolean) => Promise<void>;
  onCancel: () => void;
}

export function ProductForm({ mode, product, role, onSubmit, onCancel }: ProductFormProps) {
  const allowPrices = canEditPrices(role, mode);
  const [formError, setFormError] = useState<string | null>(null);
  const [active, setActive] = useState(product?.active ?? true);
  const manufacturers = useQuery(actionQuery("catalog.listManufacturers"));
  const priceHintId = useId();

  const {
    register,
    handleSubmit,
    control,
    setValue,
    getValues,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ProductFormInput, unknown, ProductFormValues>({
    resolver: productFormResolver,
    defaultValues: product ? productToFormValues(product) : { classification: "free", min_stock: "0" },
    mode: "onBlur",
    reValidateMode: "onChange",
  });

  const classification = useWatch({ control, name: "classification" });
  const isControlled = classification === "controlled";
  // ADR-020: controlado e antimicrobiano são escriturados no SNGPC por embalagem (caixa ou frasco).
  const needsSngpcUnit = classification === "controlled" || classification === "antimicrobial";

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values, active);
    } catch (error) {
      if (error instanceof ActionError) {
        for (const [field, messages] of Object.entries(error.appError.fieldErrors ?? {})) {
          if (messages[0]) setError(field as FieldPath<ProductFormInput>, { message: messages[0] });
        }
        setFormError(error.appError.message);
      } else {
        setFormError(GENERIC_ERROR_MESSAGE);
      }
    }
  });

  const err = (name: keyof ProductFormInput) => errors[name]?.message as string | undefined;

  return (
    <form onSubmit={submit} noValidate className="space-y-5" data-slot="product-form" aria-label={mode === "create" ? "Novo produto" : "Editar produto"}>
      {formError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-expiry-expired-border bg-expiry-expired-bg/50 px-3 py-2 text-sm text-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-expiry-expired" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2" disabled={isSubmitting}>
        <legend className="sr-only">Identificação</legend>
        <Field label="Nome comercial" error={err("name")} className="sm:col-span-2" required>
          {(p) => <input {...p} className={inputClass} {...register("name")} />}
        </Field>
        <Field label="Código de barras (EAN)" error={err("ean")}>
          {(p) => <input {...p} inputMode="numeric" className={inputClass} {...register("ean", { setValueAs: emptyToUndefined })} />}
        </Field>
        <Field label="Princípio ativo (DCB)" error={err("active_ingredient")}>
          {(p) => <input {...p} className={inputClass} {...register("active_ingredient", { setValueAs: emptyToUndefined })} />}
        </Field>
        <Field label="Apresentação" error={err("presentation")}>
          {(p) => <input {...p} placeholder="Ex.: 20 comprimidos" className={inputClass} {...register("presentation", { setValueAs: emptyToUndefined })} />}
        </Field>
        <Field label="Laboratório" error={err("manufacturer_id")}>
          {(p) => (
            <select {...p} className={inputClass} {...register("manufacturer_id", { setValueAs: emptyToUndefined })}>
              <option value="">{manufacturers.isPending ? "Carregando…" : manufacturers.isError ? "Não foi possível carregar" : "Selecione"}</option>
              {manufacturers.data?.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Registro ANVISA" error={err("anvisa_registry")}>
          {(p) => <input {...p} inputMode="numeric" className={inputClass} {...register("anvisa_registry", { setValueAs: emptyToUndefined })} />}
        </Field>
        <Field label="NCM" error={err("ncm")}>
          {(p) => <input {...p} inputMode="numeric" className={inputClass} {...register("ncm", { setValueAs: emptyToUndefined })} />}
        </Field>
      </fieldset>

      <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2" disabled={isSubmitting}>
        <legend className="mb-2 text-sm font-semibold text-foreground">Classificação</legend>
        <Field label="Classificação" error={err("classification")}>
          {(p) => (
            <select
              {...p}
              className={inputClass}
              {...register("classification", {
                onChange: (e: { target: { value: string } }) => {
                  if (e.target.value !== "controlled") setValue("controlled_list", undefined, { shouldValidate: true });
                  // Unidade SNGPC: caixa por padrão em controlado/antimicrobiano; some nas demais classes.
                  const sngpc = e.target.value === "controlled" || e.target.value === "antimicrobial";
                  setValue("sngpc_unit", sngpc ? (getValues("sngpc_unit") ?? "box") : undefined);
                },
              })}
            >
              {productClassSchema.options.map((c) => (
                <option key={c} value={c}>
                  {PRODUCT_CLASS_LABEL[c]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label="Lista (Portaria 344/98)"
          error={err("controlled_list")}
          hint={isControlled ? "Obrigatória para controlado." : "Só para controlado."}
        >
          {(p) => (
            <select {...p} disabled={!isControlled || isSubmitting} className={inputClass} {...register("controlled_list", { setValueAs: emptyToUndefined })}>
              <option value="">{isControlled ? "Selecione a lista" : "—"}</option>
              {controlledListSchema.options.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </Field>
      </fieldset>

      <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-3" disabled={isSubmitting} aria-describedby={allowPrices ? undefined : priceHintId}>
        <legend className="mb-2 text-sm font-semibold text-foreground">Preços (R$)</legend>
        {!allowPrices && (
          <p id={priceHintId} data-slot="price-hint" className="flex items-center gap-1.5 text-xs text-muted-foreground sm:col-span-3">
            <Lock className="size-3.5" aria-hidden="true" />
            Só o administrador/gerente altera preços.
          </p>
        )}
        <Field label="Custo" error={err("cost_price")}>
          {(p) => <input {...p} inputMode="decimal" disabled={!allowPrices || isSubmitting} className={inputClass} {...register("cost_price")} />}
        </Field>
        <Field label="Preço de venda" error={err("sale_price")}>
          {(p) => <input {...p} inputMode="decimal" disabled={!allowPrices || isSubmitting} className={inputClass} {...register("sale_price", { deps: ["pmc"] })} />}
        </Field>
        <Field label="PMC" error={err("pmc")} hint="Preço máximo ao consumidor">
          {(p) => <input {...p} inputMode="decimal" disabled={!allowPrices || isSubmitting} className={inputClass} {...register("pmc", { deps: ["sale_price"] })} />}
        </Field>
      </fieldset>

      <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-3" disabled={isSubmitting}>
        <legend className="mb-2 text-sm font-semibold text-foreground">Estoque e localização</legend>
        <Field label="Estoque mínimo" error={err("min_stock")}>
          {(p) => <input {...p} inputMode="numeric" className={inputClass} {...register("min_stock")} />}
        </Field>
        <Field label="Gôndola" error={err("location_aisle")}>
          {(p) => <input {...p} className={inputClass} {...register("location_aisle", { setValueAs: emptyToUndefined })} />}
        </Field>
        <Field label="Prateleira" error={err("location_shelf")}>
          {(p) => <input {...p} className={inputClass} {...register("location_shelf", { setValueAs: emptyToUndefined })} />}
        </Field>
        {needsSngpcUnit && (
          <Field label="Unidade SNGPC" error={err("sngpc_unit")} hint="Embalagem usada na escrituração (padrão: caixa)">
            {(p) => (
              <select {...p} className={inputClass} {...register("sngpc_unit", { setValueAs: (v: unknown) => (v === "" || v == null ? undefined : v) })}>
                {sngpcUnitSchema.options.map((u) => (
                  <option key={u} value={u}>
                    {SNGPC_UNIT_LABEL[u]}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {mode === "edit" && (
          <label className="flex min-h-10 items-center gap-2 text-sm text-foreground sm:col-span-3">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-4 accent-primary" />
            Produto ativo (inativo some da busca e do balcão; o estoque por lote continua)
          </label>
        )}
      </fieldset>

      <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" className="h-10" onClick={onCancel} disabled={isSubmitting}>
          Cancelar
        </Button>
        <Button type="submit" className="h-10" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          {mode === "create" ? "Cadastrar produto" : "Salvar alterações"}
        </Button>
      </div>
    </form>
  );
}

function Field({
  label,
  error,
  hint,
  required,
  className,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: (props: { id: string; "aria-invalid"?: true; "aria-describedby"?: string; "aria-required"?: true }) => ReactNode;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = error ? errorId : hint ? hintId : undefined;
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
        {required && <span className="text-destructive" aria-hidden="true"> *</span>}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy, "aria-required": required ? true : undefined })}
      {hint && !error && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
