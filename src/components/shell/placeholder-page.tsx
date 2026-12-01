import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

interface PlaceholderPageProps {
  title: string;
  description: string;
  icon: LucideIcon;
  phaseLabel?: string;
}

export function PlaceholderPage({
  title,
  description,
  icon: Icon,
  phaseLabel = "Em construção na Fase 2",
}: PlaceholderPageProps) {
  return (
    <section className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="size-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              {title}
            </h1>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
        </div>
        <span className="inline-flex w-fit items-center rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
          {phaseLabel}
        </span>
      </div>

      <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center shadow-sm">
        <p className="text-sm font-medium text-foreground">
          Tela preparada no shell do Farmácia Brito ERP
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          Use <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">Ctrl+K</kbd> ou{" "}
          <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">F2</kbd> para buscar produtos, ou{" "}
          <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">F4</kbd> para ir para Entradas.
        </p>
        <div className="mt-5 flex justify-center">
          <Link
            href="/dev/componentes"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Ver vitrine de componentes</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
