"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { formatQuantity, type PageQuery, type TurnoverRow } from "@/lib/contracts";
import { DataTable, type DataTableColumnDef } from "@/components/data-table";
import { errorMessage } from "@/lib/ui/action-error";
import { actionQuery } from "@/lib/ui/queries";
import { cn } from "@/lib/utils";
import type { ReportRange } from "./abc-tab";

const BASE_QUERY: PageQuery = { page: 1, pageSize: 50, sort: [] };

const decimal = (value: number) =>
  value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function CoverageCell({ days }: { days: number | null }) {
  if (days === null) {
    return <span className="text-xs font-medium text-muted-foreground">Sem venda</span>;
  }
  const critical = days < 7;
  return (
    <span
      data-slot="coverage-days"
      className={cn(
        "inline-flex items-center gap-1 font-medium tabular",
        critical ? "text-expiry-expired" : days < 15 ? "text-expiry-critical" : "text-foreground",
      )}
    >
      {critical && <AlertTriangle className="size-3.5" aria-hidden="true" />}
      {days === 1 ? "1 dia" : `${days} dias`}
    </span>
  );
}

const columns: DataTableColumnDef<TurnoverRow>[] = [
  {
    accessorKey: "product_name",
    header: "Produto",
    enableSorting: false,
    cell: ({ row }) => <span className="font-medium text-foreground">{row.original.product_name}</span>,
  },
  {
    accessorKey: "units_sold",
    header: "Vendidas",
    enableSorting: false,
    cell: ({ row }) => <span className="tabular">{formatQuantity(row.original.units_sold)}</span>,
  },
  {
    accessorKey: "sellable_balance",
    header: "Saldo vendável",
    enableSorting: false,
    cell: ({ row }) => <span className="tabular">{formatQuantity(row.original.sellable_balance)}</span>,
  },
  {
    accessorKey: "avg_daily_sales",
    header: "Média/dia",
    enableSorting: false,
    cell: ({ row }) => <span className="tabular">{decimal(row.original.avg_daily_sales)}</span>,
  },
  {
    accessorKey: "coverage_days",
    header: "Cobertura",
    enableSorting: false,
    cell: ({ row }) => <CoverageCell days={row.original.coverage_days} />,
  },
  {
    accessorKey: "turnover",
    header: "Giro",
    enableSorting: false,
    cell: ({ row }) =>
      row.original.turnover === null ? (
        <span className="text-muted-foreground">—</span>
      ) : (
        <span className="tabular">{decimal(row.original.turnover)}×</span>
      ),
  },
];

export function TurnoverTab({ range }: { range: ReportRange }) {
  const [query, setQuery] = useState<PageQuery>(BASE_QUERY);
  const report = useQuery(actionQuery("reports.turnover", range));
  const rows = useMemo<TurnoverRow[]>(() => report.data ?? [], [report.data]);
  const term = query.q?.trim().toLowerCase();

  const filtered = useMemo(
    () => (term ? rows.filter((row) => row.product_name.toLowerCase().includes(term)) : rows),
    [rows, term],
  );

  const page = useMemo(
    () => ({ rows: filtered.slice(0, query.pageSize), total: filtered.length, page: 1, pageSize: query.pageSize }),
    [filtered, query.pageSize],
  );

  return (
    <DataTable
      columns={columns}
      data={page}
      query={query}
      onQueryChange={setQuery}
      storageKey="reports-turnover"
      loading={report.isPending}
      error={report.isError ? errorMessage(report.error) : null}
      onRetry={() => void report.refetch()}
      searchPlaceholder="Filtrar produto"
      emptyTitle="Sem dados de giro no período"
      emptyDescription="Ajuste o período ou registre vendas para calcular a cobertura."
      csvFilename="giro-cobertura.csv"
    />
  );
}
