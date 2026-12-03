"use client";

import Link from "next/link";
import { ChevronRight, FileCheck2, History, Lock, Settings, Users } from "lucide-react";
import { useSession } from "@/lib/ui/use-session";
import { cn } from "@/lib/utils";

interface ConfigSection {
  href: string;
  title: string;
  description: string;
  icon: typeof Users;
  adminOnly: boolean;
}

const SECTIONS: ConfigSection[] = [
  {
    href: "/configuracoes/usuarios",
    title: "Usuários e permissões",
    description: "Convites, papéis de acesso e CRF do farmacêutico responsável técnico.",
    icon: Users,
    adminOnly: true,
  },
  {
    href: "/configuracoes/auditoria",
    title: "Auditoria",
    description: "Trilha imutável de alterações em estoque, preços e permissões, com antes e depois.",
    icon: History,
    adminOnly: true,
  },
  {
    href: "/configuracoes/sngpc",
    title: "SNGPC",
    description: "CPF do transmissor e códigos de documento usados na exportação do XML.",
    icon: FileCheck2,
    adminOnly: true,
  },
];

export function ConfiguracoesIndex() {
  const session = useSession();
  const role = session.data?.profile.role;
  const loading = session.isPending;

  return (
    <section className="mx-auto max-w-5xl space-y-5" aria-labelledby="config-title">
      <header className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
          <Settings className="size-5" />
        </div>
        <div>
          <h1 id="config-title" className="text-xl font-semibold tracking-tight text-foreground">
            Configurações
          </h1>
          <p className="text-sm text-muted-foreground">Administração da farmácia, dos acessos e da escrituração do SNGPC.</p>
        </div>
      </header>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2" role="status" aria-busy="true" aria-label="Carregando configurações">
          {SECTIONS.map((section) => (
            <div key={section.href} className="h-28 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {SECTIONS.map(({ href, title, description, icon: Icon, adminOnly }) => {
            const locked = adminOnly && role !== "admin";
            const content = (
              <>
                <div
                  className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-lg",
                    locked ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary",
                  )}
                  aria-hidden="true"
                >
                  {locked ? <Lock className="size-5" /> : <Icon className="size-5" />}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold text-foreground">{title}</h2>
                  {locked ? (
                    <p data-slot="config-restricted" className="mt-1 text-sm font-medium text-expiry-warning">
                      Acesso restrito ao gerente
                    </p>
                  ) : (
                    <p className="mt-1 text-sm text-muted-foreground">{description}</p>
                  )}
                </div>
                {!locked && <ChevronRight className="mt-2 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
              </>
            );

            return locked ? (
              <div
                key={href}
                data-slot="config-card-restricted"
                aria-disabled="true"
                className="flex items-start gap-3 rounded-xl border border-border bg-card p-5 text-card-foreground opacity-80 shadow-sm"
              >
                {content}
              </div>
            ) : (
              <Link
                key={href}
                href={href}
                data-slot="config-card"
                className="flex items-start gap-3 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm transition-colors hover:border-primary/40 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {content}
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
