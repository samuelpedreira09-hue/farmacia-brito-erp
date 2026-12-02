"use client";

import { useState } from "react";
import { useForm, useWatch, type FieldPath, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, Loader2 } from "lucide-react";
import type { z } from "zod";
import {
  APP_ROLE_LABEL,
  appRoleSchema,
  formatDate,
  updateUserInput,
  type UpdateUserInput,
  type UserRow,
} from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import { ActionError, GENERIC_ERROR_MESSAGE } from "@/lib/ui/action-error";
import { useSingleFlight } from "@/lib/ui/use-single-flight";
import { Field, inputClass } from "./field";

type UpdateFormInput = z.input<typeof updateUserInput>;

const resolver = zodResolver(updateUserInput) as unknown as Resolver<UpdateFormInput, unknown, UpdateUserInput>;

const emptyToUndefined = (value: unknown) => (typeof value === "string" && value.trim() === "" ? undefined : value);

export interface UserEditFormProps {
  user: UserRow;
  /** Envia ao servidor. Lança ActionError (com fieldErrors) em falha. */
  onSubmit: (values: UpdateUserInput) => Promise<void>;
  onCancel: () => void;
}

export function UserEditForm({ user, onSubmit, onCancel }: UserEditFormProps) {
  const [formError, setFormError] = useState<string | null>(null);
  const { run } = useSingleFlight();
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<UpdateFormInput, unknown, UpdateUserInput>({
    resolver,
    defaultValues: {
      id: user.id,
      full_name: user.full_name,
      role: user.role,
      active: user.active,
      crf_number: user.crf_number ?? "",
      crf_uf: user.crf_uf ?? "",
    },
    mode: "onBlur",
    reValidateMode: "onChange",
  });

  const role = useWatch({ control, name: "role" });
  const needsCrf = role === "pharmacist";

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    await run(async () => {
      try {
        await onSubmit(values);
      } catch (error) {
        if (error instanceof ActionError) {
          for (const [field, messages] of Object.entries(error.appError.fieldErrors ?? {})) {
            if (messages[0]) setError(field as FieldPath<UpdateFormInput>, { message: messages[0] });
          }
          // Mensagem do banco (ex.: "Não é possível rebaixar ou desativar o último gerente ativo.").
          setFormError(error.appError.message);
        } else {
          setFormError(GENERIC_ERROR_MESSAGE);
        }
      }
    });
  });

  const err = (name: keyof UpdateFormInput) => errors[name]?.message as string | undefined;

  return (
    <form onSubmit={submit} noValidate className="space-y-5" data-slot="user-edit-form" aria-label={`Editar ${user.full_name}`}>
      <dl className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">E-mail</dt>
          <dd className="truncate text-foreground">{user.email ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">No sistema desde</dt>
          <dd className="text-foreground tabular">{formatDate(user.created_at)}</dd>
        </div>
      </dl>

      {formError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-expiry-expired-border bg-expiry-expired-bg/50 px-3 py-2 text-sm text-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-expiry-expired" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2" disabled={isSubmitting}>
        <legend className="sr-only">Dados do usuário</legend>
        <Field label="Nome completo" error={err("full_name")} required className="sm:col-span-2">
          {(props) => <input {...props} autoComplete="name" className={inputClass} {...register("full_name")} />}
        </Field>
        <Field label="Papel" error={err("role")} required>
          {(props) => (
            <select {...props} className={inputClass} {...register("role")}>
              {appRoleSchema.options.map((value) => (
                <option key={value} value={value}>
                  {APP_ROLE_LABEL[value]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <label className="flex min-h-10 items-center gap-2 self-end text-sm text-foreground">
          <input type="checkbox" className="size-4 accent-primary" {...register("active")} />
          Usuário ativo
        </label>
      </fieldset>

      <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_7rem]" disabled={isSubmitting}>
        <legend className="mb-2 text-sm font-semibold text-foreground">CRF do farmacêutico RT</legend>
        <Field
          label="Número do CRF"
          error={err("crf_number")}
          hint={needsCrf ? "Obrigatório para farmacêutico RT." : "Só para farmacêutico RT."}
          required={needsCrf}
        >
          {(props) => (
            <input
              {...props}
              inputMode="numeric"
              autoComplete="off"
              className={inputClass}
              {...register("crf_number", { setValueAs: emptyToUndefined })}
            />
          )}
        </Field>
        <Field label="UF do CRF" error={err("crf_uf")} required={needsCrf}>
          {(props) => (
            <input
              {...props}
              maxLength={2}
              autoComplete="off"
              className={inputClass}
              {...register("crf_uf", { setValueAs: emptyToUndefined })}
            />
          )}
        </Field>
      </fieldset>

      <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" className="h-10" onClick={onCancel} disabled={isSubmitting}>
          Cancelar
        </Button>
        <Button type="submit" className="h-10" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          Salvar alterações
        </Button>
      </div>
    </form>
  );
}
