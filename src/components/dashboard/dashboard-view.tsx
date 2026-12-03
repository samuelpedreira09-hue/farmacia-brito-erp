"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CalendarRange,
  CalendarX2,
  Coins,
  PackageMinus,
  PackageX,
  RotateCw,
  ShieldAlert,
  TrendingDown,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatBRL, formatDate, formatQuantity, type DashboardSummary } from "@/lib/contracts";
import { KpiCard, type KpiTone } from "@/components/kpi-card";
import { Button } from "@/components/ui/button";
import { errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction, isMocked } from "@/lib/ui/api";
import { cn } from "@/lib/utils";

export const DASHBOARD_QUERY_KEY = ["dashboard", "summary"] as const;
export const DASHBOARD_REFETCH_MS = 5 * 60 * 1000;

type Timeline = DashboardSummary["expiry_timeline"];

/** "2026-12-07" → "07/12" (eixo do gráfico). */
export function formatWeekTick(isoDate: string): string {
  return formatDate(isoDate).slice(0, 5);
}

interface KpiDef {
  key: string;
  title: string;
  value: (s: DashboardSummary) => number;
  format: "currency" | "integer";
  subtitle: string;
  icon: LucideIcon;
  tone: KpiTone;
}

const KPIS: KpiDef[] = [
  { key: "stock_value", title: "Valor em estoque", value: (s) => s.stock_value, format: "currency", subtitle: "Saldo em estoque × custo do lote, ou do cadastro quando faltar", icon: Wallet, tone: "default" },
  { key: "expiring_30", title: "Vencem em 30 dias", value: (s) => s.expiring_30, format: "integer", subtitle: "Lotes com saldo", icon: CalendarX2, tone: "danger" },
  { key: "expiring_60", title: "Vencem em 60 dias", value: (s) => s.expiring_60, format: "integer", subtitle: "Lotes com saldo (acumulado)", icon: CalendarClock, tone: "warning" },
  { key: "expiring_90", title: "Vencem em 90 dias", value: (s) => s.expiring_90, format: "integer", subtitle: "Lotes com saldo (acumulado)", icon: CalendarRange, tone: "warning" },
  { key: "losses_month_value", title: "Perdas do mês", value: (s) => s.losses_month_value, format: "currency", subtitle: "Perdas, avarias e vencimentos", icon: TrendingDown, tone: "danger" },
  { key: "stockouts", title: "Rupturas", value: (s) => s.stockouts, format: "integer", subtitle: "Produtos ativos sem saldo vendável", icon: PackageX, tone: "default" },
];

export function DashboardView() {
  const query = useQuery({
    queryKey: DASHBOARD_QUERY_KEY,
    queryFn: async () => unwrapResult(await callAction("dashboard.getSummary")),
    refetchInterval: DASHBOARD_REFETCH_MS,
  });
  // Animação de entrada só no primeiro carregamento; refetch troca valores sem replay.
  const [chartAnimated, setChartAnimated] = useState(false);

  const summary = query.data;
  const loading = query.isPending;
  const fatalError = query.isError && !summary;

  return (
    <section className="mx-auto max-w-7xl space-y-6" aria-labelledby="dashboard-title">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 id="dashboard-title" className="text-xl font-semibold tracking-tight text-foreground">
            Visão geral
          </h1>
          <p className="text-sm text-muted-foreground">
            Estoque, validade por semana e o que precisa de ação hoje.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {isMocked("dashboard.getSummary") && (
            <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 font-medium">
              Dados de demonstração
            </span>
          )}
          {query.dataUpdatedAt > 0 && (
            <span aria-live="polite">
              Atualizado às{" "}
              {new Date(query.dataUpdatedAt).toLocaleTimeString("pt-BR", {
                hour: "2-digit",
                minute: "2-digit",
                timeZone: "America/Bahia",
              })}
              {query.isFetching && !loading ? " · atualizando…" : ""}
            </span>
          )}
        </div>
      </header>

      {fatalError ? (
        <div
          role="alert"
          data-slot="dashboard-error"
          className="flex flex-col items-center gap-3 rounded-xl border border-expiry-expired-border bg-expiry-expired-bg/40 p-8 text-center"
        >
          <AlertTriangle className="size-6 text-expiry-expired" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium text-foreground">Não foi possível carregar a visão geral.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {errorMessage(query.error, "Verifique a conexão e tente de novo.")}
            </p>
          </div>
          <Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}>
            <RotateCw className={cn("size-4", query.isFetching && "animate-spin")} aria-hidden="true" />
            Tentar novamente
          </Button>
        </div>
      ) : (
        <>
          {query.isError && summary && (
            <p role="status" className="rounded-lg border border-expiry-critical-border bg-expiry-critical-bg/40 px-3 py-2 text-sm text-foreground">
              Não foi possível atualizar agora; exibindo os últimos dados carregados.{" "}
              <button type="button" className="font-medium underline underline-offset-2" onClick={() => void query.refetch()}>
                Tentar novamente
              </button>
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6" data-slot="dashboard-kpis">
            {KPIS.map((kpi, index) => (
              <KpiCard
                key={kpi.key}
                title={kpi.title}
                value={summary ? kpi.value(summary) : 0}
                format={kpi.format}
                subtitle={kpi.subtitle}
                icon={kpi.icon}
                tone={kpi.tone}
                index={index}
                loading={loading}
              />
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <ExpiryTimelineCard timeline={summary?.expiry_timeline} loading={loading} animate={!chartAnimated} onAnimated={() => setChartAnimated(true)} />
            <ActionTodayCard summary={summary} loading={loading} />
          </div>

          <TopIdleCard rows={summary?.top_idle} loading={loading} />
        </>
      )}
    </section>
  );
}

function Card({ title, description, children, className, ...rest }: {
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
} & React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={cn("rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm", className)} {...rest}>
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

interface TooltipPayload {
  payload?: Timeline[number];
}

function TimelineTooltip({ active, payload }: { active?: boolean; payload?: TooltipPayload[] }) {
  const week = payload?.[0]?.payload;
  if (!active || !week) return null;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="font-medium">Semana de {formatDate(week.week_start)}</p>
      <p className="mt-1 tabular">{formatQuantity(week.lots)} {week.lots === 1 ? "lote" : "lotes"} · {formatQuantity(week.units)} un.</p>
      <p className="tabular">{formatBRL(week.value)} a custo</p>
    </div>
  );
}

function ExpiryTimelineCard({
  timeline,
  loading,
  animate,
  onAnimated,
}: {
  timeline?: Timeline;
  loading: boolean;
  animate: boolean;
  onAnimated: () => void;
}) {
  const hasAny = !!timeline?.some((w) => w.lots > 0);
  return (
    <Card
      title="Vencimentos por semana"
      description="Lotes com saldo que vencem nas próximas 12 semanas"
      className="xl:col-span-2"
      data-slot="expiry-timeline"
    >
      {loading || !timeline ? (
        <div className="h-64 animate-pulse rounded-lg bg-muted" role="status" aria-busy="true" aria-label="Carregando gráfico de vencimentos" />
      ) : (
        <>
          <div className="relative h-64" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 720, height: 256 }}>
              <BarChart
                data={timeline}
                accessibilityLayer={false}
                margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis
                  dataKey="week_start"
                  tickFormatter={formatWeekTick}
                  tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: "var(--color-border)" }}
                  interval={0}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip content={<TimelineTooltip />} cursor={{ fill: "var(--color-muted)", opacity: 0.6 }} />
                <Bar
                  dataKey="lots"
                  name="Lotes"
                  fill="var(--color-chart-1)"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={animate}
                  animationDuration={400}
                  onAnimationEnd={onAnimated}
                />
              </BarChart>
            </ResponsiveContainer>
            {!hasAny && (
              <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
                Nenhum lote vence nas próximas 12 semanas.
              </p>
            )}
          </div>
          {/* Mesmos dados em tabela para leitor de tela (o SVG fica aria-hidden). */}
          <table className="sr-only" data-slot="expiry-timeline-table">
            <caption>Vencimentos por semana, próximas 12 semanas</caption>
            <thead>
              <tr>
                <th scope="col">Semana</th>
                <th scope="col">Lotes</th>
                <th scope="col">Unidades</th>
                <th scope="col">Valor a custo</th>
              </tr>
            </thead>
            <tbody>
              {timeline.map((w) => (
                <tr key={w.week_start}>
                  <th scope="row">{formatDate(w.week_start)}</th>
                  <td>{formatQuantity(w.lots)}</td>
                  <td>{formatQuantity(w.units)}</td>
                  <td>{formatBRL(w.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Card>
  );
}

function ActionTodayCard({ summary, loading }: { summary?: DashboardSummary; loading: boolean }) {
  const items = summary
    ? [
        {
          key: "expired",
          count: summary.action_today.expired_to_remove,
          label: "Lotes vencidos para retirar da gôndola",
          done: "Nenhum lote vencido com saldo",
          href: "/estoque/lotes?status=expired",
          icon: PackageMinus,
          tone: "text-expiry-expired bg-expiry-expired-bg",
        },
        {
          key: "below_min",
          count: summary.action_today.below_min,
          label: "Produtos abaixo do estoque mínimo",
          done: "Todos os produtos acima do mínimo",
          href: "/alertas",
          icon: Coins,
          tone: "text-expiry-critical bg-expiry-critical-bg",
        },
        {
          key: "controlled",
          count: summary.action_today.controlled_pending,
          label: "Dispensações de controlados aguardando o RT",
          done: "Nenhuma dispensação pendente",
          href: "/controlados",
          icon: ShieldAlert,
          tone: "text-class-controlled bg-class-controlled-bg",
        },
      ]
    : [];

  return (
    <Card title="Ação hoje" description="O que precisa ser resolvido antes de fechar o dia" data-slot="action-today">
      {loading || !summary ? (
        <ul className="space-y-2" aria-busy="true" aria-label="Carregando ações do dia">
          {[0, 1, 2].map((i) => (
            <li key={i} className="h-14 animate-pulse rounded-lg bg-muted" />
          ))}
        </ul>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const Icon = item.icon;
            const pending = item.count > 0;
            return (
              <li key={item.key}>
                <Link
                  href={item.href}
                  className="group flex min-h-14 items-center gap-3 rounded-lg border border-border px-3 py-2 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", pending ? item.tone : "bg-muted text-muted-foreground")} aria-hidden="true">
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-foreground">
                      {pending ? item.label : item.done}
                    </span>
                    <span className="block text-xs text-muted-foreground">{pending ? "Abrir lista" : "Ver detalhes"}</span>
                  </span>
                  <span data-numeric className={cn("text-lg font-semibold tabular", pending ? "text-foreground" : "text-muted-foreground")}>
                    {formatQuantity(item.count)}
                  </span>
                  <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function TopIdleCard({ rows, loading }: { rows?: DashboardSummary["top_idle"]; loading: boolean }) {
  return (
    <Card title="Produtos parados" description="Top 10 com saldo e mais dias sem venda" data-slot="top-idle">
      {loading || !rows ? (
        <div className="space-y-2" role="status" aria-busy="true" aria-label="Carregando produtos parados">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-8 animate-pulse rounded-md bg-muted" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          Nenhum produto parado: todos os itens com saldo tiveram venda recente.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th scope="col" className="py-2 pr-3 font-medium">Produto</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Dias sem venda</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Saldo</th>
                <th scope="col" className="py-2 text-right font-medium">Valor a custo</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.product_id} className="border-b border-border/60 last:border-0">
                  <td className="py-2 pr-3 text-foreground">{row.product_name}</td>
                  <td className="py-2 pr-3 text-right tabular">{formatQuantity(row.days_without_sale)}</td>
                  <td className="py-2 pr-3 text-right tabular">{formatQuantity(row.balance)}</td>
                  <td className="py-2 text-right tabular">{formatBRL(row.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
