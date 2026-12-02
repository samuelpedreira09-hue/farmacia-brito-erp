"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useForm, useWatch, type Resolver } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Minus, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  PRESCRIPTION_KIND_LABEL,
  createDispensationInput,
  formatDate,
  formatQuantity,
  prescriberCouncilSchema,
  prescriptionInputSchema,
  todayInAppTz,
  type ControlledList,
  type CreateDispensationInput,
  type PrescriptionKind,
  type ProductClass,
  type ProductSearchHit,
} from "@/lib/contracts";
import { isValidCpf } from "@/lib/validators";
import { BadgeClasse } from "@/components/badge-classe";
import { Field } from "@/components/entries/manual-entry";
import { ScannerInput } from "@/components/scanner-input";
import { Button } from "@/components/ui/button";
import { ActionError, GENERIC_ERROR_MESSAGE, errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { maskDateBR, parseDateField } from "@/lib/ui/date-input";
import { allowedKinds, needsNotification, requiredKinds, validUntil, validityDays } from "@/lib/ui/prescription-rules";
import { onProductPicked } from "@/lib/ui/product-picked";
import { invalidateStockViews } from "@/lib/ui/queries";
import { useSingleFlight } from "@/lib/ui/use-single-flight";
import { cn } from "@/lib/utils";

type Prescription = CreateDispensationInput["prescription"];

/** Limite do contrato (createDispensationInput.items.max). */
export const MAX_DISPENSATION_ITEMS = 20;

export interface DispItem {
  product_id: string;
  name: string;
  presentation: string | null;
  classification: ProductClass;
  controlled_list: ControlledList | null;
  quantity: number;
  sellable: number;
}

export interface PrescriptionFormInput {
  kind: string;
  prescriber_name: string;
  prescriber_council: string;
  prescriber_number: string;
  prescriber_uf: string;
  notification_number: string;
  prescribed_on: string;
  is_electronic: boolean;
  patient_name: string;
  patient_document: string;
  patient_birth_date: string;
  patient_sex: string;
  buyer_name: string;
  buyer_document: string;
}

const EMPTY: PrescriptionFormInput = {
  kind: "",
  prescriber_name: "",
  prescriber_council: "CRM",
  prescriber_number: "",
  prescriber_uf: "BA",
  notification_number: "",
  prescribed_on: "",
  is_electronic: false,
  patient_name: "",
  patient_document: "",
  patient_birth_date: "",
  patient_sex: "",
  buyer_name: "",
  buyer_document: "",
};

export interface PrescriptionRuleContext {
  allowed: PrescriptionKind[];
  notification: boolean;
  today: string;
}

const digits = (v: string) => v.replace(/\D/g, "");
const opt = (v: string) => (v.trim() === "" ? undefined : v.trim());

/** Converte o formulário, aplica as regras do ADR-019 (tipos aceitos, CPF/notificação, data) e o schema do contrato. */
export const prescriptionResolver: Resolver<PrescriptionFormInput, PrescriptionRuleContext, Prescription> = async (values, context) => {
  const ctx = context ?? { allowed: [], notification: false, today: todayInAppTz() };
  const errors: Record<string, { type: string; message: string }> = {};
  const set = (field: keyof PrescriptionFormInput, message: string) => {
    errors[field] ??= { type: "rule", message };
  };

  const kind = values.kind as PrescriptionKind;
  if (!values.kind) set("kind", ctx.allowed.length ? "Escolha o tipo de receita" : "Adicione os itens para ver os tipos de receita aceitos");
  else if (!ctx.allowed.includes(kind)) set("kind", "Tipo de receita incompatível com os itens");

  const prescribed = parseDateField(values.prescribed_on);
  if (!prescribed.ok) set("prescribed_on", prescribed.message);
  else if (!prescribed.value) set("prescribed_on", "Informe a data da receita");
  else if (prescribed.value > ctx.today) set("prescribed_on", "A data da receita não pode ser futura");
  else if (values.kind && ctx.allowed.includes(kind) && validUntil(prescribed.value, kind) < ctx.today) {
    set("prescribed_on", `Receita vencida: valia até ${formatDate(validUntil(prescribed.value, kind))} (${validityDays(kind)} dias)`);
  }
  const birth = parseDateField(values.patient_birth_date);
  if (!birth.ok) set("patient_birth_date", birth.message);
  else if (birth.value && birth.value > ctx.today) set("patient_birth_date", "Data de nascimento no futuro");

  const cpf = digits(values.patient_document);
  if (cpf && !isValidCpf(cpf)) set("patient_document", "CPF inválido");
  if (ctx.notification && !cpf) set("patient_document", "CPF do paciente é obrigatório para listas A e B");
  if (ctx.notification && !values.notification_number.trim()) set("notification_number", "Número da notificação é obrigatório para listas A e B");
  const buyerCpf = digits(values.buyer_document);
  if (buyerCpf && !isValidCpf(buyerCpf)) set("buyer_document", "CPF do comprador inválido");

  const parsed = prescriptionInputSchema.safeParse({
    kind: values.kind || undefined,
    prescriber_name: values.prescriber_name,
    prescriber_council: values.prescriber_council,
    prescriber_number: values.prescriber_number.trim(),
    prescriber_uf: values.prescriber_uf.trim().toUpperCase(),
    patient_name: values.patient_name,
    patient_document: cpf || undefined,
    patient_birth_date: birth.ok ? birth.value : undefined,
    patient_sex: values.patient_sex || undefined,
    buyer_name: opt(values.buyer_name),
    buyer_document: buyerCpf || undefined,
    prescribed_on: prescribed.ok ? prescribed.value : undefined,
    notification_number: opt(values.notification_number),
    is_electronic: values.is_electronic,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "") as keyof PrescriptionFormInput;
      if (field && field in EMPTY) set(field, field === "buyer_name" ? "Nome do comprador com no mínimo 3 letras" : issue.message);
    }
  }
  if (Object.keys(errors).length || !parsed.success) return { values: {}, errors } as never;
  return { values: parsed.data, errors: {} };
};

type Notice = { title: string; detail?: string; counter?: boolean } | null;

interface Candidate {
  id: string;
  name: string;
  presentation: string | null;
  classification: ProductClass;
  controlled_list: ControlledList | null;
  sellable: number;
}

export function NewDispensation() {
  const client = useQueryClient();
  const [items, setItemsState] = useState<DispItem[]>([]);
  const itemsRef = useRef<DispItem[]>([]);
  const setItems = useCallback((next: DispItem[]) => {
    itemsRef.current = next;
    setItemsState(next);
  }, []);
  const [notice, setNotice] = useState<Notice>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const [scannerKey, setScannerKey] = useState(0);

  const ruleCtx = useMemo<PrescriptionRuleContext>(
    () => ({ allowed: allowedKinds(items), notification: needsNotification(items), today: todayInAppTz() }),
    [items],
  );

  const add = useCallback(
    (p: Candidate) => {
      if (!requiredKinds(p.classification, p.controlled_list)) {
        setNotice({ title: `${p.name} não exige receita retida.`, detail: "Venda pelo Balcão.", counter: true });
        return;
      }
      const current = itemsRef.current;
      const existing = current.find((i) => i.product_id === p.id);
      if (!existing && current.length >= MAX_DISPENSATION_ITEMS) {
        setNotice({ title: `Máximo de ${MAX_DISPENSATION_ITEMS} itens por dispensação.`, detail: "Registre os demais em outra dispensação." });
        return;
      }
      const quantity = (existing?.quantity ?? 0) + 1;
      if (quantity > p.sellable) {
        setNotice({ title: `Saldo vendável insuficiente de ${p.name}.`, detail: `Disponível: ${formatQuantity(p.sellable)} un.` });
        return;
      }
      setNotice(null);
      setItemsError(null);
      setItems(
        existing
          ? current.map((i) => (i.product_id === p.id ? { ...i, quantity: Math.min(999, quantity) } : i))
          : [...current, { product_id: p.id, name: p.name, presentation: p.presentation, classification: p.classification, controlled_list: p.controlled_list, quantity: 1, sellable: p.sellable }],
      );
    },
    [setItems],
  );

  const byEan = useMutation({
    mutationFn: async (ean: string) => unwrapResult(await callAction("products.getByEan", { ean })),
    onSuccess: (product, ean) => {
      if (!product) return setNotice({ title: `Nenhum produto ativo com o EAN ${ean}.` });
      add({ ...product, sellable: product.stock.sellable_balance });
    },
    onError: (e) => setNotice({ title: errorMessage(e, "Não foi possível buscar o produto.") }),
  });

  // Ctrl+K / F2: o produto escolhido vem para a dispensação (com a lista 344 via products.get).
  useEffect(
    () =>
      onProductPicked((hit: ProductSearchHit) => {
        void (async () => {
          try {
            const detail = unwrapResult(await callAction("products.get", { id: hit.id }));
            add({ ...detail.product, sellable: detail.stock.sellable_balance });
          } catch (e) {
            setNotice({ title: errorMessage(e, "Não foi possível carregar o produto.") });
          }
        })();
      }),
    [add],
  );

  const {
    register,
    handleSubmit,
    control,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PrescriptionFormInput, PrescriptionRuleContext, Prescription>({
    resolver: prescriptionResolver,
    context: ruleCtx,
    defaultValues: EMPTY,
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  // Itens mudaram: tipo escolhido que deixou de ser aceito é limpo; se só um tipo serve, já vem marcado.
  const kind = useWatch({ control, name: "kind" });
  const allowedKey = ruleCtx.allowed.join(",");
  useEffect(() => {
    const allowed = allowedKey ? (allowedKey.split(",") as PrescriptionKind[]) : [];
    if (allowed.length === 1 && kind !== allowed[0]) setValue("kind", allowed[0]!);
    else if (kind && !allowed.includes(kind as PrescriptionKind)) setValue("kind", "");
  }, [allowedKey, kind, setValue]);

  const prescribedRaw = useWatch({ control, name: "prescribed_on" });
  const prescribed = parseDateField(prescribedRaw);
  const validity =
    kind && prescribed.ok && prescribed.value && ruleCtx.allowed.includes(kind as PrescriptionKind)
      ? validUntil(prescribed.value, kind as PrescriptionKind)
      : null;

  const { run } = useSingleFlight();
  const create = useMutation({
    mutationFn: async (input: CreateDispensationInput) => unwrapResult(await callAction("dispensation.create", input)),
  });

  // handleSubmit é chamado no evento (não no render): o callback mexe em ref (itens) e no guard síncrono.
  const onValid = (prescription: Prescription) =>
    run(async () => {
      setFormError(null);
      const current = itemsRef.current;
      if (current.length === 0) {
        setItemsError("Adicione ao menos um item com receita");
        return;
      }
      // Contrato completo antes de enviar (itens 1–20, quantidade 1–999), além da receita já validada.
      const parsed = createDispensationInput.safeParse({
        prescription,
        items: current.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
      });
      if (!parsed.success) {
        const issue = parsed.error.issues.find((x) => x.path[0] === "items") ?? parsed.error.issues[0];
        const index = typeof issue?.path[1] === "number" ? issue.path[1] : -1;
        const name = index >= 0 ? current[index]?.name : undefined;
        const field = issue?.path[2];
        setItemsError(
          issue?.path[0] === "items" && issue.path.length === 1
            ? `A dispensação aceita de 1 a ${MAX_DISPENSATION_ITEMS} itens.`
            : field === "quantity"
              ? `Quantidade inválida${name ? ` em ${name}` : ""} (inteiro de 1 a 999).`
              : field === "product_id"
                ? `Item inválido${name ? `: ${name}` : ""}. Remova e leia o produto de novo.`
                : (issue?.message ?? "Confira os itens da dispensação."),
        );
        return;
      }
      try {
        await create.mutateAsync(parsed.data);
        toast.success("Dispensação registrada — aguardando o farmacêutico RT");
        setItems([]);
        reset(EMPTY);
        setScannerKey((k) => k + 1);
        await Promise.all([client.invalidateQueries({ queryKey: ["dispensation"] }), invalidateStockViews(client)]);
      } catch (error) {
        setFormError(error instanceof ActionError ? error.appError.message : GENERIC_ERROR_MESSAGE);
      }
    });

  const setQty = (id: string, raw: number) => {
    const q = Math.max(1, Math.min(999, Number.isFinite(raw) ? Math.trunc(raw) : 1));
    setItems(itemsRef.current.map((i) => (i.product_id === id ? { ...i, quantity: q } : i)));
  };
  const busy = isSubmitting || create.isPending;
  const err = (k: keyof PrescriptionFormInput) => errors[k]?.message;

  return (
    <form onSubmit={(e) => void handleSubmit(onValid)(e)} noValidate className="space-y-5" aria-label="Nova dispensação" data-slot="new-dispensation">
      {/* 1. Itens */}
      <section className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm" aria-labelledby="disp-items-title">
        <h2 id="disp-items-title" className="text-sm font-semibold text-foreground">
          Itens (controlado, antimicrobiano ou GLP-1)
        </h2>
        <div className="max-w-md">
          <ScannerInput key={scannerKey} autoFocus onScan={(ean) => byEan.mutate(ean)} disabled={byEan.isPending || busy} />
          <p className="mt-1 text-xs text-muted-foreground">
            Busca por nome: <kbd className="rounded border border-border bg-muted px-1 font-mono">Ctrl+K</kbd> ou{" "}
            <kbd className="rounded border border-border bg-muted px-1 font-mono">F2</kbd>.
          </p>
        </div>
        {notice && (
          <div role="alert" data-slot="disp-notice" className="flex items-start gap-2 rounded-lg border border-expiry-critical-border bg-expiry-critical-bg/40 p-3 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-expiry-critical" aria-hidden="true" />
            <div className="flex-1">
              <p className="font-medium text-foreground">{notice.title}</p>
              {notice.detail && (
                <p className="text-muted-foreground">
                  {notice.counter ? (
                    <Link href="/balcao" className="underline underline-offset-2">
                      {notice.detail}
                    </Link>
                  ) : (
                    notice.detail
                  )}
                </p>
              )}
            </div>
            <button type="button" aria-label="Fechar aviso" onClick={() => setNotice(null)} className="rounded p-1 text-muted-foreground hover:text-foreground">
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}
        {items.length === 0 ? (
          <p className={cn("text-sm", itemsError ? "text-destructive" : "text-muted-foreground")} role={itemsError ? "alert" : undefined}>
            {itemsError ?? "Nenhum item. Bipe o medicamento da receita."}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border" aria-label="Itens da dispensação">
            {items.map((i) => (
              <li key={i.product_id} className="flex flex-wrap items-center gap-3 px-3 py-2" aria-label={i.name}>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground">{i.name}</p>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    {i.presentation}
                    <BadgeClasse classification={i.classification} controlledList={i.controlled_list} />
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Button type="button" variant="outline" size="icon" className="size-9" aria-label={`Diminuir ${i.name}`} disabled={i.quantity <= 1} onClick={() => setQty(i.product_id, i.quantity - 1)}>
                    <Minus className="size-3.5" aria-hidden="true" />
                  </Button>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={i.quantity}
                    aria-label={`Quantidade de ${i.name}`}
                    onChange={(e) => setQty(i.product_id, e.target.valueAsNumber)}
                    className="h-9 w-16 rounded-lg border border-input bg-background text-center text-sm tabular"
                  />
                  <Button type="button" variant="outline" size="icon" className="size-9" aria-label={`Aumentar ${i.name}`} disabled={i.quantity >= Math.min(999, i.sellable)} onClick={() => setQty(i.product_id, i.quantity + 1)}>
                    <Plus className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
                <Button type="button" variant="ghost" size="icon" className="size-9" aria-label={`Remover ${i.name}`} onClick={() => setItems(itemsRef.current.filter((x) => x.product_id !== i.product_id))}>
                  <Trash2 className="size-4" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {items.length > 0 && itemsError && (
          <p role="alert" data-slot="disp-items-error" className="text-sm text-destructive">
            {itemsError}
          </p>
        )}
        {items.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {items.length} de {MAX_DISPENSATION_ITEMS} itens
          </p>
        )}
        {items.length > 0 && ruleCtx.allowed.length === 0 && (
          <p role="alert" className="text-sm text-destructive">
            Os itens exigem tipos de receita diferentes: faça dispensações separadas.
          </p>
        )}
      </section>

      {/* 2. Receita */}
      <fieldset disabled={busy} className="grid grid-cols-1 gap-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4" data-section="receita">
        <legend className="px-1 text-sm font-semibold text-foreground">Receita</legend>
        <Field label="Tipo de receita" error={err("kind")} required className="sm:col-span-2">
          {(p) => (
            <select {...p} className={inputClass} {...register("kind")} disabled={busy || ruleCtx.allowed.length === 0}>
              <option value="">{ruleCtx.allowed.length ? "Selecione" : "Adicione os itens primeiro"}</option>
              {ruleCtx.allowed.map((k) => (
                <option key={k} value={k}>
                  {PRESCRIPTION_KIND_LABEL[k]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Data da receita" error={err("prescribed_on")} required hint={validity ? `Válida até ${formatDate(validity)} (${validityDays(kind as PrescriptionKind)} dias)` : "dd/mm/aaaa"}>
          {(p) => (
            <input {...p} inputMode="numeric" placeholder="dd/mm/aaaa" className={inputClass} {...register("prescribed_on", { onChange: (e: { target: { value: string } }) => setValue("prescribed_on", maskDateBR(e.target.value)) })} />
          )}
        </Field>
        <Field label="Nº da notificação" error={err("notification_number")} required={ruleCtx.notification} hint={ruleCtx.notification ? "Obrigatório para listas A e B" : "Só para notificação A/B"}>
          {(p) => <input {...p} maxLength={30} className={inputClass} {...register("notification_number")} />}
        </Field>
        <label className="flex min-h-10 items-center gap-2 text-sm text-foreground sm:col-span-2">
          <input type="checkbox" className="size-4 accent-primary" {...register("is_electronic")} />
          Receita eletrônica
        </label>
      </fieldset>

      {/* 3. Prescritor */}
      <fieldset disabled={busy} className="grid grid-cols-1 gap-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4" data-section="prescritor">
        <legend className="px-1 text-sm font-semibold text-foreground">Prescritor</legend>
        <Field label="Nome do prescritor" error={err("prescriber_name")} required className="sm:col-span-2">
          {(p) => <input {...p} className={inputClass} {...register("prescriber_name")} />}
        </Field>
        <Field label="Conselho" error={err("prescriber_council")} required>
          {(p) => (
            <select {...p} className={inputClass} {...register("prescriber_council")}>
              {prescriberCouncilSchema.options.map((c) => (
                <option key={c} value={c}>
                  {c === "OTHER" ? "Outro" : c}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div className="grid grid-cols-[1fr_72px] gap-2">
          <Field label="Número" error={err("prescriber_number")} required>
            {(p) => <input {...p} inputMode="numeric" className={inputClass} {...register("prescriber_number")} />}
          </Field>
          <Field label="UF" error={err("prescriber_uf")} required>
            {(p) => <input {...p} maxLength={2} className={cn(inputClass, "uppercase")} {...register("prescriber_uf")} />}
          </Field>
        </div>
      </fieldset>

      {/* 4. Paciente */}
      <fieldset disabled={busy} className="grid grid-cols-1 gap-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4" data-section="paciente">
        <legend className="px-1 text-sm font-semibold text-foreground">Paciente</legend>
        <Field label="Nome do paciente" error={err("patient_name")} required className="sm:col-span-2">
          {(p) => <input {...p} className={inputClass} {...register("patient_name")} />}
        </Field>
        <Field label="CPF do paciente" error={err("patient_document")} required={ruleCtx.notification} hint={ruleCtx.notification ? "Obrigatório para listas A e B" : "Opcional"}>
          {(p) => <input {...p} inputMode="numeric" maxLength={14} className={inputClass} {...register("patient_document")} />}
        </Field>
        <Field label="Nascimento" error={err("patient_birth_date")} hint="Opcional · dd/mm/aaaa">
          {(p) => (
            <input {...p} inputMode="numeric" placeholder="dd/mm/aaaa" className={inputClass} {...register("patient_birth_date", { onChange: (e: { target: { value: string } }) => setValue("patient_birth_date", maskDateBR(e.target.value)) })} />
          )}
        </Field>
        <Field label="Sexo" error={err("patient_sex")} hint="Opcional">
          {(p) => (
            <select {...p} className={inputClass} {...register("patient_sex")}>
              <option value="">—</option>
              <option value="F">Feminino</option>
              <option value="M">Masculino</option>
            </select>
          )}
        </Field>
      </fieldset>

      {/* 5. Comprador (opcional) — ADR-020 pode acrescentar tipo/órgão/UF do documento aqui. */}
      <fieldset disabled={busy} className="grid grid-cols-1 gap-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4" data-section="comprador">
        <legend className="px-1 text-sm font-semibold text-foreground">Comprador (se não for o paciente)</legend>
        <Field label="Nome do comprador" error={err("buyer_name")} className="sm:col-span-2">
          {(p) => <input {...p} className={inputClass} {...register("buyer_name")} />}
        </Field>
        <Field label="CPF do comprador" error={err("buyer_document")}>
          {(p) => <input {...p} inputMode="numeric" maxLength={14} className={inputClass} {...register("buyer_document")} />}
        </Field>
      </fieldset>

      {formError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-expiry-expired-border bg-expiry-expired-bg/50 px-3 py-2 text-sm text-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-expiry-expired" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5" aria-hidden="true" />
          Fica pendente até o farmacêutico RT finalizar. O estoque só baixa na finalização.
        </p>
        <Button type="submit" className="h-11" disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          Registrar dispensação
        </Button>
      </div>
    </form>
  );
}

const inputClass =
  "block h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive disabled:opacity-60";
