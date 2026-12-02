"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatBRL, formatQuantity, type AbcRow, type PageQuery } from "@/lib/contracts";
import { DataTable, type DataTableColumnDef } from "@/components/data-table";
import { errorMessage } from "@/lib/ui/action-error";
import { actionQuery } from "@/lib/ui/queries";
import { cn } from "@/lib/utils";

export interface ReportRange {
  from: string;
  to: string;
}

const BASE_QUERY: PageQuery = { page: 1, pageSize: 50, sort: [] };

const percent = (value: number) =>
  `${(value * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

const CLASS_STYLE: Record<AbcRow["abc_class"], string> = {
  A: "border-expiry-ok-border bg-expiry-ok-bg text-expiry-ok",
  B: "border-expiry-warning-border bg-expiry-warning-bg text-expiry-warning",
  C: "border-border bg-muted text-muted-foreground",
};

function AbcBadge({ value }: { value: AbcRow["abc_class"] }) {
  return (
    <span
      data-slot="abc-class"
      title={`Classe ${value}`}
      className={cn("inline-flex min-w-7 items-center justify-center rounded-full border px-2 py-0.5 text-xs font-semibold", CLASS_STYLE[value])}
    >
      <span aria-hidden="true">{value}</span>
      <span className="sr-only">Classe {value}</span>
    </span>
  );
}

const columns: DataTableColumnDef<AbcRow>[] = [
  {
    accessorKey: "product_name",
    header: "Produto",
    enableSorting: false,
    cell: ({ row }) => <span className="font-medium text-foreground">{row.original.product_name}</span>,
  },
  {
    accessorKey: "units",
    header: "Unidades",
    enableSorting: false,
    cell: ({ row }) => <span className="tabular">{formatQuantity(row.original.units)}</span>,
  },
  {
    accessorKey: "revenue",
    header: "Faturamento",
    enableSorting: false,
    cell: ({ row }) => <span className="tabular">{formatBRL(row.original.revenue)}</span>,
  },
  {
    accessorKey: "share",
    header: "Participação",
    enableSorting: false,
    cell: ({ row }) => <span className="tabular">{percent(row.original.share)}</span>,
  },
  {
    accessorKey: "cumulative_share",
    header: "% acumulado",
    enableSorting: false,
    cell: ({ row }) => (
      <span data-slot="abc-cumulative" className="tabular font-medium">
        {percent(row.original.cumulative_share)}
      </span>
    ),
  },
  {
    accessorKey: "abc_class",
    header: "Classe",
    enableSorting: false,
    cell: ({ row }) => <AbcBadge value={row.original.abc_class} />,
  },
];

interface ParetoRow extends AbcRow {
  short_name: string;
  cumulative_pct: number;
}

const shortName = (name: string) => (name.length > 14 ? `${name.slice(0, 13)}…` : name);

function ParetoTooltip({ active, payload }: { active?: boolean; payload?: { payload?: ParetoRow }[] }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="max-w-56 font-medium">{row.product_name}</p>
      <p className="mt-1 tabular">{formatBRL(row.revenue)} · {formatQuantity(row.units)} un.</p>
      <p className="tabular text-muted-foreground">
        {percent(row.share)} do total · {percent(row.cumulative_share)} acumulado
      </p>
    </div>
  );
}

export function AbcTab({ range }: { range: ReportRange }) {
  const [query, setQuery] = useState<PageQuery>(BASE_QUERY);
  const report = useQuery(actionQuery("reports.abc", range));
  const rows = useMemo<AbcRow[]>(() => report.data ?? [], [report.data]);
  const term = query.q?.trim().toLowerCase();

  const filtered = useMemo(
    () => (term ? rows.filter((row) => row.product_name.toLowerCase().includes(term)) : rows),
    [rows, term],
  );

  const page = useMemo(
    () => ({ rows: filtered.slice(0, query.pageSize), total: filtered.length, page: 1, pageSize: query.pageSize }),
    [filtered, query.pageSize],
  );

  const chartRows: ParetoRow[] = useMemo(
    () => filtered.map((row) => ({ ...row, short_name: shortName(row.product_name), cumulative_pct: row.cumulative_share * 100 })),
    [filtered],
  );

  const totalRevenue = filtered.reduce((sum, row) => sum + row.revenue, 0);

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm" data-slot="abc-pareto">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Pareto do faturamento</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Barras: faturamento por produto · linha: % acumulado (classes A/B/C).</p>
          </div>
          <p className="text-xs text-muted-foreground">
            Faturamento no período: <span className="font-medium text-foreground tabular">{formatBRL(totalRevenue)}</span>
          </p>
        </div>

        {report.isPending ? (
          <div className="mt-4 h-64 animate-pulse rounded-lg bg-muted" aria-busy="true" aria-label="Carregando gráfico da curva ABC" />
        ) : report.isError ? (
          <p className="mt-4 rounded-lg border border-expiry-expired-border bg-expiry-expired-bg/40 px-3 py-6 text-center text-sm text-foreground">
            Não foi possível carregar o gráfico. Use “Tentar novamente” na tabela abaixo.
          </p>
        ) : chartRows.length === 0 ? (
          <p className="mt-4 py-16 text-center text-sm text-muted-foreground">Nenhuma venda no período selecionado.</p>
        ) : (
          <>
            <p className="sr-only">
              Gráfico de Pareto com {chartRows.length} produtos. No topo, {chartRows[0]?.product_name} responde por{" "}
              {percent(chartRows[0]?.cumulative_share ?? 0)} do faturamento acumulado.
            </p>
            <div className="mt-4 h-64" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 720, height: 256 }}>
                <ComposedChart data={chartRows} margin={{ top: 8, right: 8, bottom: 8, left: -8 }}>
                  <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="short_name"
                    tick={{ fill: "var(--color-muted-foreground)", fontSize: 10 }}
                    tickLine={false}
                    axisLine={{ stroke: "var(--color-border)" }}
                    interval={0}
                    height={44}
                  />
                  <YAxis
                    yAxisId="revenue"
                    tick={{ fill: "var(--color-muted-foreground)", fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value: number) => (value >= 1000 ? `${Math.round(value / 100) / 10} mil` : String(value))}
                  />
                  <YAxis
                    yAxisId="cumulative"
                    orientation="right"
                    domain={[0, 100]}
                    tick={{ fill: "var(--color-muted-foreground)", fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value: number) => `${value}%`}
                  />
                  <Tooltip content={<ParetoTooltip />} cursor={{ fill: "var(--color-muted)", opacity: 0.6 }} />
                  <Legend wrapperStyle={{ fontSize: 11, color: "var(--color-muted-foreground)" }} />
                  <Bar
                    yAxisId="revenue"
                    dataKey="revenue"
                    name="Faturamento"
                    fill="var(--color-chart-1)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={40}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="cumulative"
                    type="monotone"
                    dataKey="cumulative_pct"
                    name="% acumulado"
                    stroke="var(--color-chart-2)"
                    strokeWidth={2}
                    dot={{ r: 3, fill: "var(--color-chart-2)" }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </section>

      <DataTable
        columns={columns}
        data={page}
        query={query}
        onQueryChange={setQuery}
        storageKey="reports-abc"
        loading={report.isPending}
        error={report.isError ? errorMessage(report.error) : null}
        onRetry={() => void report.refetch()}
        searchPlaceholder="Filtrar produto"
        emptyTitle="Nenhuma venda no período"
        emptyDescription="Ajuste o período para incluir dias com vendas registradas."
        csvFilename="curva-abc.csv"
      />
    </div>
  );
}
