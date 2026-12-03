"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AlertOctagon, AlertTriangle, ArrowRight, Bell, CalendarClock, PackageX, RotateCw, TrendingDown, type LucideIcon } from "lucide-react";
import { formatDate, formatQuantity, type Alert, type AlertKind } from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/ui/action-error";
import { actionQuery } from "@/lib/ui/queries";
import { cn } from "@/lib/utils";

interface KindMeta {
  title: string;
  hint: string;
  icon: LucideIcon;
  tone: string;
}

export const ALERT_KIND_ORDER: AlertKind[] = ["expired_with_stock", "expiry_critical", "out_of_stock", "below_min", "expiry_warning"];

const KIND_META: Record<AlertKind, KindMeta> = {
  expired_with_stock: { title: "Vencidos com saldo", hint: "Retirar da gôndola e dar baixa por vencimento.", icon: AlertOctagon, tone: "bg-expiry-expired-bg text-expiry-expired" },
  expiry_critical: { title: "Vencem em até 30 dias", hint: "Priorizar a venda (FEFO) ou negociar troca.", icon: AlertTriangle, tone: "bg-expiry-critical-bg text-expiry-critical" },
  out_of_stock: { title: "Sem estoque vendável", hint: "Produto ativo com mínimo definido e saldo vendável zerado.", icon: PackageX, tone: "bg-expiry-expired-bg text-expiry-expired" },
  below_min: { title: "Abaixo do estoque mínimo", hint: "Incluir no próximo pedido de compra.", icon: TrendingDown, tone: "bg-expiry-critical-bg text-expiry-critical" },
  expiry_warning: { title: "Vencem em 31 a 90 dias", hint: "Acompanhar o giro desses lotes.", icon: CalendarClock, tone: "bg-expiry-warning-bg text-expiry-warning" },
};

const LOT_STATUS: Partial<Record<AlertKind, string>> = {
  expired_with_stock: "expired",
  expiry_critical: "critical",
  expiry_warning: "warning",
};

export function alertHref(alert: Alert): string {
  const status = LOT_STATUS[alert.kind];
  if (alert.lot_number && status) {
    return `/estoque/lotes?${new URLSearchParams({ status, q: alert.lot_number })}`;
  }
  return `/estoque/produtos?${new URLSearchParams({ id: alert.product_id })}`;
}

function alertDetail(alert: Alert): string {
  if (alert.kind === "out_of_stock") return `Saldo vendável 0 · mínimo ${formatQuantity(alert.min_stock)}`;
  if (alert.kind === "below_min") return `Saldo vendável ${formatQuantity(alert.balance)} · mínimo ${formatQuantity(alert.min_stock)}`;
  const days = alert.days_to_expiry ?? 0;
  const when = days < 0 ? `venceu há ${formatQuantity(-days)} ${days === -1 ? "dia" : "dias"}` : days === 0 ? "vence hoje" : `vence em ${formatQuantity(days)} ${days === 1 ? "dia" : "dias"}`;
  return `Lote ${alert.lot_number ?? "—"} · ${alert.expires_on ? formatDate(alert.expires_on) : "—"} (${when}) · ${formatQuantity(alert.balance)} un.`;
}

export function groupAlerts(alerts: Alert[]): { kind: AlertKind; items: Alert[] }[] {
  return ALERT_KIND_ORDER.map((kind) => ({ kind, items: alerts.filter((a) => a.kind === kind) })).filter((g) => g.items.length > 0);
}

export function AlertsView() {
  const alerts = useQuery({ ...actionQuery("alerts.list", { limit: 500 }), refetchInterval: 5 * 60 * 1000 });
  const groups = groupAlerts(alerts.data ?? []);

  return (
    <section className="mx-auto max-w-5xl space-y-5" aria-labelledby="alerts-title">
      <header className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
          <Bell className="size-5" />
        </div>
        <div>
          <h1 id="alerts-title" className="text-xl font-semibold tracking-tight text-foreground">
            Alertas
          </h1>
          <p className="text-sm text-muted-foreground">Validade e estoque mínimo, do mais urgente ao menos urgente.</p>
        </div>
      </header>

      {alerts.isPending ? (
        <div className="space-y-3" role="status" aria-busy="true" aria-label="Carregando alertas">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : alerts.isError ? (
        <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-expiry-expired-border bg-expiry-expired-bg/40 p-8 text-center">
          <AlertTriangle className="size-6 text-expiry-expired" aria-hidden="true" />
          <p className="text-sm text-foreground">{errorMessage(alerts.error, "Não foi possível carregar os alertas.")}</p>
          <Button variant="outline" onClick={() => void alerts.refetch()}>
            <RotateCw className="size-4" aria-hidden="true" />
            Tentar novamente
          </Button>
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center" data-slot="alerts-empty">
          <p className="text-sm font-medium text-foreground">Nenhum alerta agora.</p>
          <p className="mt-1 text-sm text-muted-foreground">Nenhum lote vencido ou vencendo em 90 dias e todos os produtos acima do mínimo.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <nav aria-label="Resumo dos alertas" className="flex flex-wrap gap-2">
            {groups.map(({ kind, items }) => (
              <a
                key={kind}
                href={`#alertas-${kind}`}
                className="inline-flex min-h-9 items-center gap-2 rounded-full border border-border bg-card px-3 text-sm text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {KIND_META[kind].title}
                <span className="rounded-full bg-muted px-1.5 text-xs font-semibold tabular">{items.length}</span>
              </a>
            ))}
          </nav>
          {groups.map(({ kind, items }) => {
            const meta = KIND_META[kind];
            const Icon = meta.icon;
            return (
              <section
                key={kind}
                id={`alertas-${kind}`}
                aria-labelledby={`alertas-${kind}-title`}
                data-slot="alert-group"
                data-kind={kind}
                className="scroll-mt-20 rounded-xl border border-border bg-card p-4 shadow-sm"
              >
                <div className="flex items-start gap-3">
                  <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", meta.tone)} aria-hidden="true">
                    <Icon className="size-4" />
                  </span>
                  <div>
                    <h2 id={`alertas-${kind}-title`} className="text-sm font-semibold text-foreground">
                      {meta.title} <span className="font-normal text-muted-foreground">({items.length})</span>
                    </h2>
                    <p className="text-xs text-muted-foreground">{meta.hint}</p>
                  </div>
                </div>
                <ul className="mt-3 divide-y divide-border">
                  {items.map((alert) => (
                    <li key={`${alert.kind}-${alert.product_id}-${alert.lot_id ?? ""}`}>
                      <Link
                        href={alertHref(alert)}
                        className="group flex min-h-12 items-center gap-3 rounded-md px-2 py-2 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-foreground">{alert.product_name}</span>
                          <span className="block truncate text-xs text-muted-foreground">{alertDetail(alert)}</span>
                        </span>
                        <span className="hidden text-xs text-muted-foreground sm:inline">{alert.lot_id ? "Ver lote" : "Ver produto"}</span>
                        <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}
