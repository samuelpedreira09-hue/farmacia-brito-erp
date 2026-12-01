"use client";

import { useId, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Eye, EyeOff, Loader2, LogIn } from "lucide-react";
import { signInInput, type SignInInput } from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/shell/brand-mark";
import { GENERIC_ERROR_MESSAGE } from "@/lib/ui/action-error";
import { callAction, isMocked } from "@/lib/ui/api";
import { safeNext } from "@/lib/ui/safe-next";
import { SESSION_QUERY_KEY } from "@/lib/ui/use-session";
import { cn } from "@/lib/utils";

const inputClass =
  "block h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive aria-invalid:ring-destructive/20 disabled:opacity-60";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const next = safeNext(searchParams.get("next"));
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const ids = { email: useId(), password: useId(), emailError: useId(), passwordError: useId(), formError: useId() };

  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<SignInInput>({
    resolver: zodResolver(signInInput),
    defaultValues: { email: "", password: "" },
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    let result;
    try {
      result = await callAction("auth.signIn", values);
    } catch {
      setFormError(GENERIC_ERROR_MESSAGE);
      return;
    }
    if (!result.ok) {
      const { error } = result;
      for (const [field, messages] of Object.entries(error.fieldErrors ?? {})) {
        if ((field === "email" || field === "password") && messages[0]) {
          setError(field, { message: messages[0] });
        }
      }
      setFormError(error.message);
      if (error.code === "UNAUTHENTICATED") setFocus("password");
      return;
    }
    // Sessão nova: descarta cache de outro usuário antes de entrar.
    queryClient.clear();
    queryClient.setQueryData(SESSION_QUERY_KEY, result.data);
    router.replace(next);
    router.refresh();
  });

  return (
    <div className="w-full max-w-sm">
      <div className="mb-8 flex justify-center">
        <BrandMark />
      </div>
      <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-sm">
        <h1 className="text-lg font-semibold tracking-tight text-foreground">Entrar</h1>
        <p className="mt-1 text-sm text-muted-foreground">Use o e-mail e a senha cadastrados pelo gerente.</p>

        <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4" aria-describedby={formError ? ids.formError : undefined}>
          {formError && (
            <div
              id={ids.formError}
              role="alert"
              data-slot="login-error"
              className="flex items-start gap-2 rounded-lg border border-expiry-expired-border bg-expiry-expired-bg/50 px-3 py-2 text-sm text-foreground"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-expiry-expired" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor={ids.email} className="text-sm font-medium text-foreground">
              E-mail
            </label>
            <input
              id={ids.email}
              type="email"
              autoComplete="username"
              inputMode="email"
              autoFocus
              disabled={isSubmitting}
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? ids.emailError : undefined}
              className={inputClass}
              {...register("email")}
            />
            {errors.email && (
              <p id={ids.emailError} className="text-xs text-destructive">
                {errors.email.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor={ids.password} className="text-sm font-medium text-foreground">
              Senha
            </label>
            <div className="relative">
              <input
                id={ids.password}
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                disabled={isSubmitting}
                aria-invalid={errors.password ? true : undefined}
                aria-describedby={errors.password ? ids.passwordError : undefined}
                className={cn(inputClass, "pr-11")}
                {...register("password")}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                aria-pressed={showPassword}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
              </button>
            </div>
            {errors.password && (
              <p id={ids.passwordError} className="text-xs text-destructive">
                {errors.password.message}
              </p>
            )}
          </div>

          <Button type="submit" className="h-11 w-full" disabled={isSubmitting}>
            {isSubmitting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <LogIn className="size-4" aria-hidden="true" />
            )}
            {isSubmitting ? "Entrando…" : "Entrar"}
          </Button>
        </form>
      </div>
      <p className="mt-4 text-center text-xs text-muted-foreground">
        Esqueceu a senha? Peça ao gerente para redefinir.
      </p>
      {isMocked("auth.signIn") && (
        <p className="mt-2 text-center text-xs text-muted-foreground" data-slot="login-demo-hint">
          Demonstração: admin@farmaciabrito.dev · senha farmacia123
        </p>
      )}
    </div>
  );
}
