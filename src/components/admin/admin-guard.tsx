"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Lock, Settings } from "lucide-react";
import { useSession } from "@/lib/ui/use-session";

/**
 * Área administrativa: usuários e auditoria só para o gerente (RLS do banco também barra).
 * Enquanto a sessão carrega, mostra o esqueleto; sem permissão, o aviso em pt-BR.
 */
export function AdminGuard({ children }: { children: ReactNode }) {
  const session = useSession();

  if (session.isPending) {
    return (
      <div className="mx-auto max-w-7xl space-y-3" role="status" aria-busy="true" aria-label="Carregando permissões">
        <div className="h-10 w-64 animate-pulse rounded-lg bg-muted" />
        <div className="h-96 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }

  if (session.data?.profile.role !== "admin") return <RestrictedNotice />;

  return <>{children}</>;
}

export function RestrictedNotice() {
  return (
    <section
      data-slot="admin-restricted"
      aria-labelledby="admin-restricted-title"
      className="mx-auto max-w-lg rounded-xl border border-border bg-card p-8 text-center text-card-foreground shadow-sm"
    >
      <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-expiry-warning-bg text-expiry-warning" aria-hidden="true">
        <Lock className="size-6" />
      </div>
      <h1 id="admin-restricted-title" className="mt-4 text-lg font-semibold tracking-tight text-foreground">
        Acesso restrito ao gerente
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Esta área é exclusiva do administrador/gerente da farmácia. Peça a ele para liberar o seu acesso.
      </p>
      <Link
        href="/configuracoes"
        className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
      >
        <Settings className="size-4" aria-hidden="true" />
        Voltar para Configurações
      </Link>
    </section>
  );
}
