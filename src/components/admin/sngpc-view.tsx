"use client";

import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, FileCheck2, Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  BUYER_DOCUMENT_TYPE_LABEL,
  buyerDocumentTypeSchema,
  updateSngpcSettingsInput,
  type SngpcSettingsOutput,
} from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import { ActionError, GENERIC_ERROR_MESSAGE, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { actionQuery } from "@/lib/ui/queries";
import { useSingleFlight } from "@/lib/ui/use-single-flight";
import { Field, inputClass } from "./field";

const CPF_MESSAGE = "CPF do transmissor deve ter 11 dígitos";
const CODE_MESSAGE = "Código numérico do SNGPC";

/** Erros por campo; "form" é a mensagem geral do formulário. */
type FieldErrors = Record<string, string>;

export function SngpcView() {
  const settings = useQuery(actionQuery("sngpc.getSettings"));

  if (settings.isPending) {
    return (
      <div className="mx-auto max-w-4xl space-y-3" role="status" aria-busy="true" aria-label="Carregando configurações do SNGPC">
        <div className="h-10 w-64 animate-pulse rounded-lg bg-muted" />
        <div className="h-72 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }

  if (settings.isError || !settings.data) {
    return (
      <p role="alert" className="mx-auto max-w-4xl text-sm text-destructive">
        Não foi possível carregar as configurações do SNGPC. Tente novamente.
      </p>
    );
  }

  // key pela versão carregada: o formulário nasce preenchido, sem setState dentro de effect.
  return <SngpcForm key={settings.dataUpdatedAt} initial={settings.data} />;
}

function SngpcForm({ initial }: { initial: SngpcSettingsOutput }) {
  const [cpf, setCpf] = useState(initial.transmitter_cpf ?? "");
  const [codes, setCodes] = useState<Record<string, string>>({ ...initial.document_codes });
  const [missing, setMissing] = useState<string[]>(initial.missing);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { run } = useSingleFlight();

  function clearFieldError(key: string) {
    setFieldErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function validate(): { errors: FieldErrors; input: unknown } | null {
    const errors: FieldErrors = {};
    const trimmed = cpf.trim();
    if (trimmed && !/^[0-9]{11}$/.test(trimmed)) errors.transmitter_cpf = CPF_MESSAGE;

    const filled: Record<string, string> = {};
    for (const type of buyerDocumentTypeSchema.options) {
      const value = (codes[type] ?? "").trim();
      if (!value) continue;
      if (!/^[0-9]{1,2}$/.test(value)) {
        errors[`document_codes.${type}`] = CODE_MESSAGE;
        continue;
      }
      filled[type] = value;
    }

    const input = {
      transmitter_cpf: trimmed || undefined,
      document_codes: Object.keys(filled).length ? filled : undefined,
    };
    const parsed = updateSngpcSettingsInput.safeParse(input);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".");
        if (key) errors[key] ??= issue.message;
      }
    }
    if (!input.transmitter_cpf && !input.document_codes) {
      errors.form = "Informe o CPF do transmissor ou ao menos um código de documento.";
    }

    if (Object.keys(errors).length) return { errors, input };
    return { errors, input: parsed.success ? parsed.data : input };
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setSuccess(null);
    const result = validate();
    if (!result) return;
    if (Object.keys(result.errors).length) {
      setFieldErrors(result.errors);
      setFormError(result.errors.form ?? null);
      return;
    }
    setFieldErrors({});
    void run(async () => {
      setSaving(true);
      try {
        const out = unwrapResult(await callAction("sngpc.updateSettings", result.input));
        setCpf(out.transmitter_cpf ?? "");
        setCodes({ ...out.document_codes });
        setMissing(out.missing);
        setSuccess("Configurações do SNGPC salvas.");
        toast.success("Configurações do SNGPC salvas.");
      } catch (error) {
        // Erros do banco (ex.: BUSINESS_RULE) chegam em pt-BR, prontos para exibir.
        setFormError(error instanceof ActionError ? error.appError.message : GENERIC_ERROR_MESSAGE);
      } finally {
        setSaving(false);
      }
    });
  }

  return (
    <section className="mx-auto max-w-4xl space-y-5" aria-labelledby="sngpc-title">
      <header className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
          <FileCheck2 className="size-5" />
        </div>
        <div>
          <h1 id="sngpc-title" className="text-xl font-semibold tracking-tight text-foreground">
            Configurações do SNGPC
          </h1>
          <p className="text-sm text-muted-foreground">
            CPF do transmissor e códigos de documento usados no XML de movimentação e inventário.
          </p>
        </div>
      </header>

      <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <p>
          Os códigos vêm do XSD oficial do SNGPC (<span className="font-mono text-xs">st_TipoDocumento</span>). Campos em
          branco não alteram o que já está gravado.
        </p>
      </div>

      {missing.length > 0 ? (
        <section
          data-slot="sngpc-missing"
          aria-labelledby="sngpc-missing-title"
          className="rounded-xl border border-expiry-warning-border bg-expiry-warning-bg/40 p-4"
        >
          <h2 id="sngpc-missing-title" className="text-sm font-semibold text-foreground">
            Pendências para gerar o XML
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {missing.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ) : (
        <p data-slot="sngpc-complete" className="text-sm text-muted-foreground">
          Configuração completa para gerar o XML.
        </p>
      )}

      <form onSubmit={submit} noValidate className="space-y-5 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm" data-slot="sngpc-form" aria-label="Configurações do SNGPC">
        {formError && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-expiry-expired-border bg-expiry-expired-bg/50 px-3 py-2 text-sm text-foreground">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-expiry-expired" aria-hidden="true" />
            <span>{formError}</span>
          </div>
        )}
        {success && (
          <div role="status" className="flex items-start gap-2 rounded-lg border border-expiry-ok-border bg-expiry-ok-bg/50 px-3 py-2 text-sm text-foreground">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-expiry-ok" aria-hidden="true" />
            <span>{success}</span>
          </div>
        )}

        <fieldset className="space-y-3" disabled={saving}>
          <legend className="text-sm font-semibold text-foreground">Transmissor</legend>
          <Field
            label="CPF do transmissor"
            error={fieldErrors.transmitter_cpf}
            hint="Só números. É o CPF do farmacêutico responsável técnico que transmite o SNGPC."
            className="max-w-xs"
          >
            {(props) => (
              <input
                {...props}
                inputMode="numeric"
                autoComplete="off"
                placeholder="00000000000"
                maxLength={11}
                value={cpf}
                onChange={(event) => {
                  setCpf(event.target.value.replace(/\D/g, "").slice(0, 11));
                  clearFieldError("transmitter_cpf");
                }}
                className={inputClass}
              />
            )}
          </Field>
        </fieldset>

        <fieldset className="space-y-3" disabled={saving}>
          <legend className="text-sm font-semibold text-foreground">Códigos de documento (st_TipoDocumento)</legend>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {buyerDocumentTypeSchema.options.map((type) => (
              <Field key={type} label={BUYER_DOCUMENT_TYPE_LABEL[type]} error={fieldErrors[`document_codes.${type}`]}>
                {(props) => (
                  <input
                    {...props}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="Ex.: 2"
                    maxLength={2}
                    value={codes[type] ?? ""}
                    onChange={(event) => {
                      setCodes((current) => ({ ...current, [type]: event.target.value.replace(/\D/g, "").slice(0, 2) }));
                      clearFieldError(`document_codes.${type}`);
                    }}
                    className={inputClass}
                  />
                )}
              </Field>
            ))}
          </div>
        </fieldset>

        <div className="flex justify-end border-t border-border pt-4">
          <Button type="submit" className="h-10" disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            Salvar configurações
          </Button>
        </div>
      </form>
    </section>
  );
}
