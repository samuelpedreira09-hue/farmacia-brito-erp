"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { useForm, type Resolver } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, PackageCheck, PackageSearch, X } from "lucide-react";
import { toast } from "sonner";
import {
  formatQuantity,
  registerEntryInput,
  type GetByEanOutput,
  type RegisterEntryInput,
} from "@/lib/contracts";
import { BadgeClasse } from "@/components/badge-classe";
import { ScannerInput } from "@/components/scanner-input";
import { Button } from "@/components/ui/button";
import { ActionError, GENERIC_ERROR_MESSAGE, errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { maskDateBR, parseDateField } from "@/lib/ui/date-input";
import { parseIntegerBR, parseMoneyBR } from "@/lib/ui/parse-number";
import { actionQuery, invalidateStockViews } from "@/lib/ui/queries";
import { cn } from "@/lib/utils";

type Product = NonNullable<GetByEanOutput>;

export interface EntryFormInput {
  lot_number: string;
  expires_on: string;
  manufactured_on: string;
  quantity: string;
  unit_cost: string;
  supplier_id: string;
  invoice_number: string;
  invoice_date: string;
}

const EMPTY: EntryFormInput = {
  lot_number: "",
  expires_on: "",
  manufactured_on: "",
  quantity: "",
  unit_cost: "",
  supplier_id: "",
  invoice_number: "",
  invoice_date: "",
};

/** Controlados e antimicrobianos exigem a data da NF para o SNGPC (dataNotaFiscal). */
export function requiresInvoiceDate(classification: Product["classification"]): boolean {
  return classification === "controlled" || classification === "antimicrobial";
}

/** Converte os textos (datas dd/MM/aaaa, inteiro e BRL) e valida com registerEntryInput do contrato. */
export function entryResolver(
  productId: string,
  invoiceDateRequired = false,
): Resolver<EntryFormInput, unknown, RegisterEntryInput> {
  return async (values) => {
    const errors: Record<string, { type: string; message: string }> = {};
    const expires = parseDateField(values.expires_on);
    const manufactured = parseDateField(values.manufactured_on);
    const invoiceDate = parseDateField(values.invoice_date);
    const quantity = parseIntegerBR(values.quantity);
    const cost = parseMoneyBR(values.unit_cost);
    if (!expires.ok) errors.expires_on = { type: "format", message: expires.message };
    else if (!expires.value) errors.expires_on = { type: "required", message: "Informe a validade" };
    if (!manufactured.ok) errors.manufactured_on = { type: "format", message: manufactured.message };
    if (!invoiceDate.ok) errors.invoice_date = { type: "format", message: invoiceDate.message };
    else if (invoiceDateRequired && !invoiceDate.value) {
      errors.invoice_date = { type: "required", message: "Informe a data da NF" };
    }
    if (!quantity.ok) errors.quantity = { type: "format", message: quantity.message };
    else if (quantity.value === undefined) errors.quantity = { type: "required", message: "Informe a quantidade" };
    if (!cost.ok) errors.unit_cost = { type: "format", message: cost.message };

    const parsed = registerEntryInput.safeParse({
      product_id: productId,
      lot_number: values.lot_number,
      expires_on: expires.ok ? expires.value : undefined,
      manufactured_on: manufactured.ok ? manufactured.value : undefined,
      quantity: quantity.ok ? quantity.value : undefined,
      unit_cost: cost.ok ? cost.value : undefined,
      supplier_id: values.supplier_id || undefined,
      invoice_number: values.invoice_number.trim() || undefined,
      invoice_date: invoiceDate.ok ? invoiceDate.value : undefined,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "");
        if (field && !errors[field]) errors[field] = { type: issue.code, message: issue.message };
      }
    }
    if (Object.keys(errors).length || !parsed.success) return { values: {}, errors } as never;
    return { values: parsed.data, errors: {} };
  };
}

/** Erro do banco "lote já existe com validade diferente" vai para o campo Validade. */
export function isExpiryConflict(message: string): boolean {
  return /já existe com validade/i.test(message);
}

export function ManualEntry() {
  const client = useQueryClient();
  const [scanKey, setScanKey] = useState(0);
  const [lookup, setLookup] = useState<{ ean: string; product: Product | null } | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const byEan = useMutation({
    mutationFn: async (ean: string) => unwrapResult(await callAction("products.getByEan", { ean })),
    onSuccess: (product, ean) => {
      setLookupError(null);
      setLookup({ ean, product });
    },
    onError: (error) => setLookupError(errorMessage(error, "Não foi possível buscar o produto.")),
  });

  function reset() {
    setLookup(null);
    setLookupError(null);
    setScanKey((k) => k + 1); // remonta o scanner com foco automático
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,420px)_1fr]">
      <div className="space-y-3">
        <ScannerInput
          key={scanKey}
          autoFocus
          label="Leitor de código de barras"
          onScan={(ean) => byEan.mutate(ean)}
          disabled={byEan.isPending}
        />
        {byEan.isPending && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Buscando produto…
          </p>
        )}
        {lookupError && (
          <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {lookupError}
          </p>
        )}
        {lookup && lookup.product === null && (
          <div role="status" data-slot="entry-not-found" className="rounded-xl border border-expiry-critical-border bg-expiry-critical-bg/40 p-4 text-sm">
            <p className="flex items-center gap-2 font-medium text-foreground">
              <PackageSearch className="size-4" aria-hidden="true" />
              Nenhum produto ativo com o EAN {lookup.ean}.
            </p>
            <p className="mt-1 text-muted-foreground">Cadastre o produto antes de dar entrada, ou importe a NF-e para cadastrar na conferência.</p>
            <Link href="/estoque/produtos?id=new" className="mt-3 inline-flex min-h-9 items-center rounded-lg border border-border bg-card px-3 font-medium hover:bg-muted">
              Cadastrar produto
            </Link>
          </div>
        )}
        {!lookup && !byEan.isPending && !lookupError && (
          <p className="text-sm text-muted-foreground">Bipe o código de barras do produto para começar a entrada.</p>
        )}
      </div>

      {lookup?.product && (
        <EntryForm
          key={lookup.product.id + scanKey}
          product={lookup.product}
          onCancel={reset}
          onDone={async (message) => {
            toast.success(message);
            await invalidateStockViews(client);
            reset();
          }}
        />
      )}
    </div>
  );
}

function EntryForm({ product, onCancel, onDone }: { product: Product; onCancel: () => void; onDone: (message: string) => Promise<void> }) {
  const suppliers = useQuery(actionQuery("catalog.listSuppliers"));
  const [formError, setFormError] = useState<string | null>(null);
  const invoiceDateRequired = requiresInvoiceDate(product.classification);
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<EntryFormInput, unknown, RegisterEntryInput>({
    resolver: entryResolver(product.id, invoiceDateRequired),
    defaultValues: EMPTY,
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  // Durante o envio o fieldset fica desabilitado: o foco no campo com erro só pode ir depois.
  const [focusAfterSubmit, setFocusAfterSubmit] = useState<keyof EntryFormInput | null>(null);
  useEffect(() => {
    if (!isSubmitting && focusAfterSubmit) setFocus(focusAfterSubmit);
  }, [isSubmitting, focusAfterSubmit, setFocus]);

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    setFocusAfterSubmit(null);
    try {
      const out = unwrapResult(await callAction("stock.registerEntry", values));
      await onDone(
        `Entrada registrada: +${formatQuantity(values.quantity)} un. no lote ${out.lot.lot_number} (${out.lot_created ? "lote novo" : "somado ao lote existente"}).`,
      );
    } catch (error) {
      if (error instanceof ActionError) {
        const { appError } = error;
        if (isExpiryConflict(appError.message)) {
          setError("expires_on", { message: appError.message });
          setFocusAfterSubmit("expires_on");
          return;
        }
        for (const [field, messages] of Object.entries(appError.fieldErrors ?? {})) {
          if (messages[0] && field in EMPTY) setError(field as keyof EntryFormInput, { message: messages[0] });
        }
        setFormError(appError.message);
      } else {
        setFormError(GENERIC_ERROR_MESSAGE);
      }
    }
  });

  const dateProps = (name: "expires_on" | "manufactured_on" | "invoice_date") =>
    register(name, { onChange: (e: { target: { value: string } }) => setValue(name, maskDateBR(e.target.value)) });

  return (
    <form onSubmit={submit} noValidate className="space-y-4 rounded-xl border border-border bg-card p-4 shadow-sm" data-slot="entry-form" aria-label={`Entrada de ${product.name}`}>
      <div className="flex items-start gap-3">
        <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
          <PackageCheck className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-foreground">{product.name}</p>
          <p className="text-xs text-muted-foreground">
            {[product.presentation, product.ean].filter(Boolean).join(" · ")} · saldo vendável {formatQuantity(product.stock.sellable_balance)} un.
          </p>
          <div className="mt-1.5">
            <BadgeClasse classification={product.classification} controlledList={product.controlled_list} />
          </div>
        </div>
        <Button type="button" variant="ghost" size="icon" onClick={onCancel} aria-label="Trocar produto (ler outro código)">
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>

      {formError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-expiry-expired-border bg-expiry-expired-bg/50 px-3 py-2 text-sm text-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-expiry-expired" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <fieldset disabled={isSubmitting} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <legend className="sr-only">Dados do lote</legend>
        <Field label="Lote" error={errors.lot_number?.message} required>
          {(p) => <input {...p} autoFocus autoComplete="off" className={inputClass} {...register("lot_number")} />}
        </Field>
        <Field label="Validade" error={errors.expires_on?.message} hint="dd/mm/aaaa" required>
          {(p) => <input {...p} inputMode="numeric" placeholder="dd/mm/aaaa" className={inputClass} {...dateProps("expires_on")} />}
        </Field>
        <Field label="Fabricação" error={errors.manufactured_on?.message} hint="Opcional · dd/mm/aaaa">
          {(p) => <input {...p} inputMode="numeric" placeholder="dd/mm/aaaa" className={inputClass} {...dateProps("manufactured_on")} />}
        </Field>
        <Field label="Quantidade (un.)" error={errors.quantity?.message} required>
          {(p) => <input {...p} inputMode="numeric" className={inputClass} {...register("quantity")} />}
        </Field>
        <Field label="Custo unitário (R$)" error={errors.unit_cost?.message} hint="Opcional">
          {(p) => <input {...p} inputMode="decimal" className={inputClass} {...register("unit_cost")} />}
        </Field>
        <Field label="Fornecedor" error={errors.supplier_id?.message} hint="Opcional">
          {(p) => (
            <select {...p} className={inputClass} {...register("supplier_id")}>
              <option value="">{suppliers.isPending ? "Carregando…" : suppliers.isError ? "Não foi possível carregar" : "Selecione"}</option>
              {suppliers.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Nº da NF" error={errors.invoice_number?.message} hint="Opcional">
          {(p) => <input {...p} className={inputClass} maxLength={20} {...register("invoice_number")} />}
        </Field>
        <Field
          label="Data da NF"
          error={errors.invoice_date?.message}
          hint={invoiceDateRequired ? "Obrigatória para controlado/antimicrobiano · dd/mm/aaaa" : "Opcional · dd/mm/aaaa"}
          required={invoiceDateRequired}
        >
          {(p) => <input {...p} inputMode="numeric" placeholder="dd/mm/aaaa" className={inputClass} {...dateProps("invoice_date")} />}
        </Field>
      </fieldset>

      <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" className="h-10" onClick={onCancel} disabled={isSubmitting}>
          Cancelar
        </Button>
        <Button type="submit" className="h-10" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          Registrar entrada
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Lote já existente do mesmo produto soma ao saldo (a validade precisa ser a mesma).</p>
    </form>
  );
}

const inputClass =
  "block h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive disabled:opacity-60";

export function Field({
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
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
        {required && <span className="text-destructive" aria-hidden="true"> *</span>}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy, "aria-required": required ? true : undefined })}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">
            {hint}
          </p>
        )
      )}
    </div>
  );
}
