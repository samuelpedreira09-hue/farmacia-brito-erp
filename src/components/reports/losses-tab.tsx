"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { TrendingDown } from "lucide-react";
import { LOSS_REASON_LABEL, formatBRL, formatQuantity, type LossRow, type PageQuery } from "@/lib/contracts";
import { DataTable, type DataTableColumnDef } from "@/components/data-table";
import { KpiCard } from "@/components/kpi-card";
import { errorMessage } from "@/lib/ui/action-error";
import { actionQuery } from "@/lib/ui/queries";
import type { ReportRange } from "./abc-tab";

const BASE_QUERY: PageQuery = { page: 1, pageSize: 50, sort: [] };

/** "2026-11-01" → "11/2026". */
export const monthLabel = (month: string): string => {
  const [year, monthNumber] = month.slice(0, 7).split("-");
  return `${monthNumber}/${year}`;
};

/** Vencimento tem rótulo próprio; perda usa o motivo oficial do SNGPC (LOSS_REASON_LABEL). */
export function lossReasonLabel(row: Pick<LossRow, "type" | "loss_reason_code">): string {
  if (row.type === "expiry") return "Vencimento";
  if (row.loss_reason_code !== null) return LOSS_REASON_LABEL[row.loss_reason_code] ?? "Perda/avaria";
  return "Perda/avaria";
}

const columns: DataTableColumnDef<LossRow>[] = [
  {
    accessorKey: "month",
    header: "Mês",
    enableSorting: false,
    cell: ({ row }) => <span className="tabular text-muted-foreground">{monthLabel(row.original.month)}</span>,
  },
  {
    accessorKey: "product_name",
    header: "Produto",
    enableSorting: false,
    cell: ({ row }) => <span className="font-medium text-foreground">{row.original.product_name}</span>,
  },
  {
    accessorKey: "loss_reason_code",
    header: "Motivo",
    enableSorting: false,
    cell: ({ row }) => {
      const isExpiry = row.original.type === "expiry";
      return (
        <span
          data-slot="loss-reason"
          className={isExpiry ? "font-medium text-expiry-expired" : "text-foreground"}
        >
          {lossReasonLabel(row.original)}
        </span>
      );
    },
  },
  {
    accessorKey: "units",
    header: "Unidades",
    enableSorting: false,
    cell: ({ row }) => <span className="tabular">{formatQuantity(row.original.units)}</span>,
  },
  {
    accessorKey: "value",
    header: "Valor",
    enableSorting: false,
    cell: ({ row }) => <span className="tabular font-medium">{formatBRL(row.original.value)}</span>,
  },
];

export function LossesTab({ range }: { range: ReportRange }) {
  const [query, setQuery] = useState<PageQuery>(BASE_QUERY);
  const report = useQuery(actionQuery("reports.losses", range));
  const rows = useMemo<LossRow[]>(() => report.data ?? [], [report.data]);
  const term = query.q?.trim().toLowerCase();

  const filtered = useMemo(
    () => (term ? rows.filter((row) => row.product_name.toLowerCase().includes(term)) : rows),
    [rows, term],
  );

  const page = useMemo(
    () => ({ rows: filtered.slice(0, query.pageSize), total: filtered.length, page: 1, pageSize: query.pageSize }),
    [filtered, query.pageSize],
  );

  const totalValue = filtered.reduce((sum, row) => sum + row.value, 0);
  const totalUnits = filtered.reduce((sum, row) => sum + row.units, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:max-w-md" data-slot="losses-kpi">
        <KpiCard
          title="Perdas no período"
          value={totalValue}
          format="currency"
          icon={TrendingDown}
          tone="danger"
          subtitle={
            report.isError
              ? "Não foi possível calcular o total."
              : `${formatQuantity(filtered.length)} lançamentos · ${formatQuantity(totalUnits)} unidades`
          }
          loading={report.isPending}
        />
      </div>

      <DataTable
        columns={columns}
        data={page}
        query={query}
        onQueryChange={setQuery}
        storageKey="reports-losses"
        loading={report.isPending}
        error={report.isError ? errorMessage(report.error) : null}
        onRetry={() => void report.refetch()}
        searchPlaceholder="Filtrar produto"
        emptyTitle="Nenhuma perda no período"
        emptyDescription="Não há perdas, avarias ou vencimentos registrados nesse intervalo."
        csvFilename="perdas.csv"
      />
    </div>
  );
}
