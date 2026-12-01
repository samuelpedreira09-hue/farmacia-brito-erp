"use client";

import { useState } from "react";
import Link from "next/link";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Loader2, PackagePlus, Search, Undo2 } from "lucide-react";
import { toast } from "sonner";
import {
  PRODUCT_CLASS_LABEL,
  controlledListSchema,
  formatBRL,
  formatDateTime,
  formatQuantity,
  productClassSchema,
  type ConfirmNfeOutput,
  type NfeDraft,
  type NfeItemSuggestion,
} from "@/lib/contracts";
import { BadgeClasse } from "@/components/badge-classe";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { maskDateBR } from "@/lib/ui/date-input";
import { useSingleFlight } from "@/lib/ui/use-single-flight";
import { actionQuery, invalidateStockViews } from "@/lib/ui/queries";
import { cn } from "@/lib/utils";
import { Field } from "./manual-entry";
import {
  buildConfirmPayload,
  initialItemState,
  newProductDraftFrom,
  totalUnits,
  validateItem,
  type ItemState,
  type NewProductDraft,
  type PickedProduct,
} from "./nfe-review-model";

const inputClass =
  "block h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive disabled:opacity-60";

const MATCH_LABEL = { ean: "Sugestão por EAN", name: "Sugestão por nome", manual: "Escolhido na busca" } as const;

interface NfeReviewProps {
  draft: NfeDraft;
  onClose: () => void;
}

export function NfeReview({ draft, onClose }: NfeReviewProps) {
  const client = useQueryClient();
  const [items, setItems] = useState<ItemState[]>(() => draft.items.map(initialItemState));
  const [submitted, setSubmitted] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [result, setResult] = useState<ConfirmNfeOutput | null>(null);

  const validations = items.map(validateItem);
  const ready = validations.filter((v) => v.payload !== null).length;
  const payload = buildConfirmPayload(draft, items);
  const undecided = items.filter((i) => !i.decision).length;

  const { run: runConfirmOnce } = useSingleFlight();
  const { run: runCancelOnce } = useSingleFlight();
  const confirm = useMutation({
    mutationFn: async () => unwrapResult(await callAction("nfe.confirm", payload)),
    onSuccess: async (out) => {
      setResult(out);
      await Promise.all([invalidateStockViews(client), client.invalidateQueries({ queryKey: ["nfe"] })]);
    },
  });
  const cancel = useMutation({
    mutationFn: async () => unwrapResult(await callAction("nfe.cancel", { id: draft.import.id })),
    onSuccess: async () => {
      toast.success("Rascunho da NF-e cancelado.");
      await client.invalidateQueries({ queryKey: ["nfe"] });
      setCancelOpen(false);
      onClose();
    },
  });

  const update = (index: number, patch: Partial<ItemState>) =>
    setItems((prev) => prev.map((it, i) => (i === index ? { ...it, ...patch } : it)));

  if (result) {
    const units = result.entries.reduce((s, e) => s + e.movement.quantity, 0);
    return (
      <div role="status" data-slot="nfe-confirmed" className="space-y-3 rounded-xl border border-expiry-ok-border bg-expiry-ok-bg/40 p-5">
        <p className="flex items-center gap-2 text-base font-semibold text-foreground">
          <CheckCircle2 className="size-5 text-expiry-ok" aria-hidden="true" />
          NF-e {draft.import.number} confirmada
        </p>
        <p className="text-sm text-foreground">
          {formatQuantity(result.entries.length)} {result.entries.length === 1 ? "entrada registrada" : "entradas registradas"} · {formatQuantity(units)} un. no estoque
          {result.created_product_ids.length > 0 && ` · ${result.created_product_ids.length} ${result.created_product_ids.length === 1 ? "produto cadastrado" : "produtos cadastrados"}`}.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/estoque/lotes" className="inline-flex min-h-9 items-center rounded-lg border border-border bg-card px-3 text-sm font-medium hover:bg-muted">
            Ver lotes
          </Link>
          <Button variant="outline" className="h-9" onClick={onClose}>
            Importar outra NF-e
          </Button>
        </div>
      </div>
    );
  }

  const readOnly = draft.import.status !== "draft";

  return (
    <div className="space-y-4" data-slot="nfe-review">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm sm:flex-row sm:items-start sm:justify-between">
        <div className="text-sm">
          <p className="text-base font-semibold text-foreground">
            NF-e {draft.import.number} · série {draft.import.series}
          </p>
          <p className="text-muted-foreground">
            {draft.supplier.legal_name} · CNPJ {draft.supplier.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")}
            {!draft.supplier.exists && <span className="ml-1.5 rounded border border-border bg-muted px-1.5 text-xs">fornecedor novo: será cadastrado</span>}
          </p>
          <p className="text-muted-foreground">
            Emitida em {formatDateTime(draft.import.issued_at)} · total {formatBRL(draft.import.total_amount)} · {draft.items.length} {draft.items.length === 1 ? "item" : "itens"}
          </p>
        </div>
        <Button variant="ghost" className="h-9 self-start" onClick={onClose}>
          <Undo2 className="size-4" aria-hidden="true" />
          Voltar ao histórico
        </Button>
      </div>

      {readOnly ? (
        <p role="status" className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-foreground">
          Esta NF-e está {draft.import.status === "confirmed" ? "confirmada" : "cancelada"}; a conferência não pode mais ser alterada.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          Confira cada item: escolha o produto (ou cadastre um novo), confirme lote, validade e unidades por embalagem. Nada é gravado até você confirmar.
        </p>
      )}

      <ol className="space-y-3" aria-label="Itens da NF-e">
        {draft.items.map((suggestion, index) => (
          <ItemCard
            key={suggestion.item.id}
            suggestion={suggestion}
            state={items[index]!}
            errors={submitted || items[index]!.decision ? validations[index]!.errors : {}}
            showAll={submitted}
            disabled={readOnly || confirm.isPending}
            onChange={(patch) => update(index, patch)}
          />
        ))}
      </ol>

      {!readOnly && (
        <div className="sticky bottom-0 z-10 -mx-1 flex flex-col gap-3 rounded-xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur-xs sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-foreground" aria-live="polite" data-slot="nfe-progress">
            <strong>{ready}</strong> de {items.length} itens prontos
            {undecided > 0 && <span className="text-expiry-critical"> · {undecided} sem produto decidido</span>}
          </p>
          {confirm.isError && (
            <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {errorMessage(confirm.error, "Não foi possível confirmar a NF-e.")}
            </p>
          )}
          <div className="flex gap-2">
            <Button variant="outline" className="h-10" onClick={() => setCancelOpen(true)} disabled={confirm.isPending}>
              Cancelar rascunho
            </Button>
            <Button
              className="h-10"
              disabled={!payload || confirm.isPending}
              aria-describedby="nfe-confirm-hint"
              onClick={() => {
                setSubmitted(true);
                if (payload) void runConfirmOnce(() => confirm.mutateAsync());
              }}
            >
              {confirm.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              Confirmar entrada
            </Button>
            <span id="nfe-confirm-hint" className="sr-only">
              {payload ? "Todos os itens estão decididos." : "Confirmar fica disponível quando todos os itens estiverem decididos e válidos."}
            </span>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancelar o rascunho desta NF-e?"
        description="Nenhuma entrada é gravada. Para lançar esta nota depois, importe o XML de novo."
        confirmLabel="Cancelar rascunho"
        cancelLabel="Voltar"
        destructive
        pending={cancel.isPending}
        onConfirm={() => void runCancelOnce(() => cancel.mutateAsync())}
      >
        {cancel.isError && (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(cancel.error, "Não foi possível cancelar o rascunho.")}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}

function ItemCard({
  suggestion,
  state,
  errors,
  showAll,
  disabled,
  onChange,
}: {
  suggestion: NfeItemSuggestion;
  state: ItemState;
  errors: ReturnType<typeof validateItem>["errors"];
  showAll: boolean;
  disabled: boolean;
  onChange: (patch: Partial<ItemState>) => void;
}) {
  const { item } = suggestion;
  const [picking, setPicking] = useState(false);
  const total = totalUnits(item.quantity, state.units_per_package);
  const noSuggestion = !suggestion.suggested_product;
  const decision = state.decision;
  const show = (key: keyof typeof errors) => (showAll || key !== "decision" ? errors[key] : undefined);

  return (
    <li
      data-slot="nfe-item"
      data-decided={decision ? "true" : "false"}
      aria-label={`Item ${item.item_number}: ${item.description}`}
      className={cn(
        "rounded-xl border bg-card p-4 shadow-sm",
        !decision ? "border-expiry-critical-border bg-expiry-critical-bg/20" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">
            Item {item.item_number}
            {item.supplier_code && ` · cód. ${item.supplier_code}`}
            {item.ean && ` · EAN ${item.ean}`}
          </p>
          <p className="font-medium text-foreground">{item.description}</p>
          <p className="text-xs text-muted-foreground">
            {formatQuantity(item.quantity)} na nota × {formatBRL(item.unit_cost)}
          </p>
        </div>
        {noSuggestion && (
          <span className="rounded-full border border-expiry-critical-border bg-expiry-critical-bg px-2.5 py-0.5 text-xs font-medium text-expiry-critical">
            Sem sugestão
          </span>
        )}
      </div>

      {/* Decisão do produto */}
      <div className="mt-3 rounded-lg border border-border p-3" data-slot="nfe-decision">
        {decision?.kind === "existing" && !picking ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">{MATCH_LABEL[decision.match]}:</span>
            <span className="font-medium text-foreground">{decision.product.name}</span>
            {decision.product.presentation && <span className="text-xs text-muted-foreground">{decision.product.presentation}</span>}
            <BadgeClasse classification={decision.product.classification} />
            {!disabled && (
              <span className="ml-auto flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => setPicking(true)}>
                  Escolher outro
                </Button>
                <Button variant="ghost" size="sm" onClick={() => onChange({ decision: { kind: "new", draft: newProductDraftFrom(suggestion) } })}>
                  Cadastrar novo
                </Button>
              </span>
            )}
          </div>
        ) : decision?.kind === "new" && !picking ? (
          <NewProductFields
            draft={decision.draft}
            errors={errors}
            disabled={disabled}
            onChange={(draft) => onChange({ decision: { kind: "new", draft } })}
            onPick={() => setPicking(true)}
          />
        ) : (
          <ProductPicker
            initialQuery={item.ean ?? item.description.split(" ").slice(0, 2).join(" ")}
            disabled={disabled}
            onPick={(product) => {
              setPicking(false);
              onChange({ decision: { kind: "existing", product, match: "manual" } });
            }}
            onNew={() => {
              setPicking(false);
              onChange({ decision: { kind: "new", draft: newProductDraftFrom(suggestion) } });
            }}
            onCancel={decision ? () => setPicking(false) : undefined}
          />
        )}
        {show("decision") && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {errors.decision}
          </p>
        )}
      </div>

      {/* Lote, validade e embalagem */}
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Field label="Lote" error={errors.lot_number} required>
          {(p) => <input {...p} disabled={disabled} value={state.lot_number} onChange={(e) => onChange({ lot_number: e.target.value })} className={inputClass} maxLength={40} />}
        </Field>
        <Field label="Validade" error={errors.expires_on} required>
          {(p) => (
            <input {...p} disabled={disabled} inputMode="numeric" placeholder="dd/mm/aaaa" value={state.expires_on} onChange={(e) => onChange({ expires_on: maskDateBR(e.target.value) })} className={inputClass} />
          )}
        </Field>
        <Field label="Fabricação" error={errors.manufactured_on}>
          {(p) => (
            <input {...p} disabled={disabled} inputMode="numeric" placeholder="dd/mm/aaaa" value={state.manufactured_on} onChange={(e) => onChange({ manufactured_on: maskDateBR(e.target.value) })} className={inputClass} />
          )}
        </Field>
        <Field label="Unidades por embalagem" error={errors.units_per_package} hint={`Sugerido pela nota: ${item.units_per_package}`}>
          {(p) => <input {...p} disabled={disabled} inputMode="numeric" value={state.units_per_package} onChange={(e) => onChange({ units_per_package: e.target.value })} className={inputClass} />}
        </Field>
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-foreground">Total em unidades</p>
          <p className="flex h-9 items-center text-sm font-semibold tabular text-foreground" data-slot="nfe-total-units" aria-live="polite">
            {total === null ? "—" : `${formatQuantity(item.quantity)} × ${formatQuantity(Number(state.units_per_package.replace(/\./g, "")))} = ${formatQuantity(total)} un.`}
          </p>
        </div>
      </div>
    </li>
  );
}

function NewProductFields({
  draft,
  errors,
  disabled,
  onChange,
  onPick,
}: {
  draft: NewProductDraft;
  errors: ReturnType<typeof validateItem>["errors"];
  disabled: boolean;
  onChange: (draft: NewProductDraft) => void;
  onPick: () => void;
}) {
  const set = (patch: Partial<NewProductDraft>) => onChange({ ...draft, ...patch });
  const manufacturers = useQuery(actionQuery("catalog.listManufacturers"));
  return (
    <div className="space-y-3" data-slot="nfe-new-product">
      <div className="flex items-center gap-2">
        <PackagePlus className="size-4 text-primary" aria-hidden="true" />
        <p className="text-sm font-medium text-foreground">Cadastrar produto novo</p>
        {!disabled && (
          <Button variant="ghost" size="sm" className="ml-auto" onClick={onPick}>
            Buscar existente
          </Button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Nome comercial" error={errors["new.name"]} required className="sm:col-span-2">
          {(p) => <input {...p} disabled={disabled} value={draft.name} onChange={(e) => set({ name: e.target.value })} className={inputClass} />}
        </Field>
        <Field label="EAN" error={errors["new.ean"]}>
          {(p) => <input {...p} disabled={disabled} inputMode="numeric" value={draft.ean} onChange={(e) => set({ ean: e.target.value })} className={inputClass} />}
        </Field>
        <Field label="Princípio ativo (DCB)" error={errors["new.active_ingredient"]} hint="Para achar na busca por princípio ativo">
          {(p) => <input {...p} disabled={disabled} value={draft.active_ingredient} onChange={(e) => set({ active_ingredient: e.target.value })} className={inputClass} />}
        </Field>
        <Field label="Apresentação" error={errors["new.presentation"]}>
          {(p) => <input {...p} disabled={disabled} placeholder="Ex.: 20 comprimidos" value={draft.presentation} onChange={(e) => set({ presentation: e.target.value })} className={inputClass} />}
        </Field>
        <Field label="Laboratório" error={errors["new.manufacturer_id"]}>
          {(p) => (
            <select {...p} disabled={disabled} value={draft.manufacturer_id} onChange={(e) => set({ manufacturer_id: e.target.value })} className={inputClass}>
              <option value="">{manufacturers.isPending ? "Carregando…" : manufacturers.isError ? "Não foi possível carregar" : "Selecione"}</option>
              {manufacturers.data?.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="NCM" error={errors["new.ncm"]}>
          {(p) => <input {...p} disabled={disabled} inputMode="numeric" value={draft.ncm} onChange={(e) => set({ ncm: e.target.value })} className={inputClass} />}
        </Field>
        <Field label="Classificação">
          {(p) => (
            <select
              {...p}
              disabled={disabled}
              value={draft.classification}
              onChange={(e) => {
                const classification = e.target.value as NewProductDraft["classification"];
                set({ classification, controlled_list: classification === "controlled" ? draft.controlled_list : "" });
              }}
              className={inputClass}
            >
              {productClassSchema.options.map((c) => (
                <option key={c} value={c}>
                  {PRODUCT_CLASS_LABEL[c]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Lista (344/98)" error={errors["new.controlled_list"]}>
          {(p) => (
            <select
              {...p}
              disabled={disabled || draft.classification !== "controlled"}
              value={draft.controlled_list}
              onChange={(e) => set({ controlled_list: e.target.value as NewProductDraft["controlled_list"] })}
              className={inputClass}
            >
              <option value="">{draft.classification === "controlled" ? "Selecione" : "—"}</option>
              {controlledListSchema.options.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Preço de venda (R$)" error={errors["new.sale_price"]}>
          {(p) => <input {...p} disabled={disabled} inputMode="decimal" value={draft.sale_price} onChange={(e) => set({ sale_price: e.target.value })} className={inputClass} />}
        </Field>
        <Field label="PMC (R$)" error={errors["new.pmc"]}>
          {(p) => <input {...p} disabled={disabled} inputMode="decimal" value={draft.pmc} onChange={(e) => set({ pmc: e.target.value })} className={inputClass} />}
        </Field>
      </div>
    </div>
  );
}

function ProductPicker({
  initialQuery,
  disabled,
  onPick,
  onNew,
  onCancel,
}: {
  initialQuery: string;
  disabled: boolean;
  onPick: (product: PickedProduct) => void;
  onNew: () => void;
  onCancel?: () => void;
}) {
  const [q, setQ] = useState(initialQuery);
  const term = q.trim().slice(0, 100);
  const search = useQuery({
    ...actionQuery("products.search", { q: term, limit: 8 }),
    enabled: term.length > 0 && !disabled,
    placeholderData: keepPreviousData,
  });
  return (
    <div className="space-y-2" data-slot="nfe-picker">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            aria-label="Buscar produto do cadastro"
            disabled={disabled}
            value={q}
            maxLength={100}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nome, princípio ativo ou EAN"
            className={cn(inputClass, "pl-8")}
          />
        </div>
        <Button variant="outline" size="sm" className="h-9" onClick={onNew} disabled={disabled}>
          <PackagePlus className="size-3.5" aria-hidden="true" />
          Cadastrar novo
        </Button>
        {onCancel && (
          <Button variant="ghost" size="sm" className="h-9" onClick={onCancel}>
            Manter escolha
          </Button>
        )}
      </div>
      {term.length === 0 ? (
        <p className="text-xs text-muted-foreground">Digite para buscar no cadastro.</p>
      ) : search.isPending ? (
        <p className="text-xs text-muted-foreground" role="status">
          Buscando…
        </p>
      ) : search.isError ? (
        <p role="alert" className="text-xs text-destructive">
          {errorMessage(search.error, "Não foi possível buscar produtos.")}{" "}
          <button type="button" className="underline" onClick={() => void search.refetch()}>
            Tentar novamente
          </button>
        </p>
      ) : search.data.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nenhum produto encontrado. Use “Cadastrar novo”.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border" aria-label="Resultados da busca">
          {search.data.map((hit) => (
            <li key={hit.id}>
              <button
                type="button"
                onClick={() => onPick({ id: hit.id, name: hit.name, ean: hit.ean, presentation: hit.presentation, classification: hit.classification })}
                className="flex min-h-10 w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
              >
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{hit.name}</span>
                <span className="hidden text-xs text-muted-foreground sm:inline">{hit.presentation}</span>
                <BadgeClasse classification={hit.classification} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
