"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ShoppingCart } from "lucide-react";
import { formatBRL, formatQuantity, type PageQuery, type PurchaseSuggestionRow } from "@/lib/contracts";
import { DataTable, type CsvColumn, type DataTableColumnDef } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/ui/action-error";
import { actionQuery } from "@/lib/ui/queries";
import { cn } from "@/lib/utils";

const BASE_QUERY: PageQuery = { page: 1, pageSize: 50, sort: [] };

const decimal = (value: number) =>
  value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const columns: DataTableColumnDef<PurchaseSuggestionRow>[] = [
  {
    accessorKey: "product_name",
    header: "Produto",
    enableSorting: false,
    cell: ({ row }) => <span className="font-medium text-foreground">{row.original.product_name}</span>,
  },
  {
    accessorKey: "sellable_balance",
    header: "Saldo",
    enableSorting: false,
    cell: ({ row }) => <span className="tabular">{formatQuantity(row.original.sellable_balance)}</span>,
  },
  {
    accessorKey: "min_stock",
    header: "Mínimo",
    enableSorting: false,
    cell: ({ row }) => <span className="tabular">{formatQuantity(row.original.min_stock)}</span>,
  },
  {
    accessorKey: "avg_daily_sales",
    header: "Média/dia",
    enableSorting: false,
    cell: ({ row }) => <span className="tabular">{decimal(row.original.avg_daily_sales)}</span>,
  },
  {
    accessorKey: "suggested_quantity",
    header: "Sugerido",
    enableSorting: false,
    cell: ({ row }) => (
      <span className={cn("tabular font-semibold", row.original.suggested_quantity > 0 ? "text-primary" : "text-muted-foreground")}>
        {formatQuantity(row.original.suggested_quantity)}
      </span>
    ),
  },
  {
    accessorKey: "last_unit_cost",
    header: "Custo unit.",
    enableSorting: false,
    cell: ({ row }) =>
      row.original.last_unit_cost === null ? (
        <span className="text-muted-foreground">—</span>
      ) : (
        <span className="tabular">{formatBRL(row.original.last_unit_cost)}</span>
      ),
  },
  {
    accessorKey: "supplier_name",
    header: "Fornecedor",
    enableSorting: false,
    cell: ({ row }) => row.original.supplier_name ?? <span className="text-muted-foreground">Sem fornecedor</span>,
  },
];

const csvColumns: CsvColumn<PurchaseSuggestionRow>[] = [
  { header: "Produto", accessor: (row) => row.product_name },
  { header: "Saldo vendável", accessor: (row) => row.sellable_balance },
  { header: "Estoque mínimo", accessor: (row) => row.min_stock },
  { header: "Média diária", accessor: (row) => row.avg_daily_sales },
  { header: "Quantidade sugerida", accessor: (row) => row.suggested_quantity },
  { header: "Custo unitário", accessor: (row) => row.last_unit_cost },
  { header: "Fornecedor", accessor: (row) => row.supplier_name },
];

export interface PurchaseParams {
  cover_days: number;
  history_days: number;
}

export const DEFAULT_PURCHASE_PARAMS: PurchaseParams = { cover_days: 30, history_days: 90 };

/** Valida os campos do formulário; devolve a mensagem pt-BR ou null quando está tudo certo. */
export function parsePurchaseParams(coverRaw: string, historyRaw: string): { params?: PurchaseParams; message: string | null } {
  const cover = Number(coverRaw);
  if (!Number.isInteger(cover) || cover < 1 || cover > 180) {
    return { message: "Cobertura deve ser um número inteiro de 1 a 180 dias." };
  }
  const history = Number(historyRaw);
  if (!Number.isInteger(history) || history < 7 || history > 365) {
    return { message: "Histórico deve ser um número inteiro de 7 a 365 dias." };
  }
  return { params: { cover_days: cover, history_days: history }, message: null };
}

export function PurchaseTab() {
  const [query, setQuery] = useState<PageQuery>(BASE_QUERY);
  const [cover, setCover] = useState(String(DEFAULT_PURCHASE_PARAMS.cover_days));
  const [history, setHistory] = useState(String(DEFAULT_PURCHASE_PARAMS.history_days));
  const [params, setParams] = useState<PurchaseParams>(DEFAULT_PURCHASE_PARAMS);
  const [formError, setFormError] = useState<string | null>(null);

  const report = useQuery(actionQuery("reports.purchaseSuggestion", params));
  const rows = useMemo<PurchaseSuggestionRow[]>(() => report.data ?? [], [report.data]);
  const term = query.q?.trim().toLowerCase();

  const filtered = useMemo(
    () => (term ? rows.filter((row) => row.product_name.toLowerCase().includes(term)) : rows),
    [rows, term],
  );

  const page = useMemo(
    () => ({ rows: filtered.slice(0, query.pageSize), total: filtered.length, page: 1, pageSize: query.pageSize }),
    [filtered, query.pageSize],
  );

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parsePurchaseParams(cover, history);
    setFormError(parsed.message);
    if (parsed.params) setParams(parsed.params);
  }

  const suggestedTotal = filtered.filter((row) => row.suggested_quantity > 0).length;

  return (
    <div className="space-y-4">
      <form
        onSubmit={onSubmit}
        className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm sm:flex-row sm:items-end"
        aria-label="Parâmetros da sugestão de compra"
      >
        <div className="flex flex-col gap-1">
          <label htmlFor="purchase-cover" className="text-xs font-medium text-muted-foreground">
            Cobertura (dias)
          </label>
          <input
            id="purchase-cover"
            type="number"
            inputMode="numeric"
            min={1}
            max={180}
            step={1}
            value={cover}
            onChange={(event) => setCover(event.target.value)}
            aria-invalid={formError ? true : undefined}
            className="h-9 w-28 rounded-lg border border-input bg-background px-2.5 text-sm text-foreground tabular focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="purchase-history" className="text-xs font-medium text-muted-foreground">
            Histórico (dias)
          </label>
          <input
            id="purchase-history"
            type="number"
            inputMode="numeric"
            min={7}
            max={365}
            step={1}
            value={history}
            onChange={(event) => setHistory(event.target.value)}
            aria-invalid={formError ? true : undefined}
            className="h-9 w-28 rounded-lg border border-input bg-background px-2.5 text-sm text-foreground tabular focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
        </div>
        <Button type="submit" className="h-9">
          <ShoppingCart className="size-4" aria-hidden="true" />
          Aplicar
        </Button>
        <p className="pb-2 text-xs text-muted-foreground">
          Projeta a cobertura usando a média diária dos últimos dias de histórico.
        </p>
        {formError && (
          <p role="alert" className="pb-2 text-sm font-medium text-destructive">
            {formError}
          </p>
        )}
      </form>

      <p className="text-xs text-muted-foreground" aria-live="polite">
        {report.isPending
          ? "Calculando sugestão…"
          : report.isError
            ? "Não foi possível calcular a sugestão."
            : `${formatQuantity(suggestedTotal)} produto(s) com compra sugerida para ${params.cover_days} dias de cobertura.`}
      </p>

      <DataTable
        columns={columns}
        data={page}
        query={query}
        onQueryChange={setQuery}
        storageKey="reports-purchase"
        loading={report.isPending}
        error={report.isError ? errorMessage(report.error) : null}
        onRetry={() => void report.refetch()}
        searchPlaceholder="Filtrar produto"
        emptyTitle="Nenhuma compra sugerida"
        emptyDescription="Com essa cobertura e histórico, nenhum produto precisa de reposição."
        csvColumns={csvColumns}
        csvFilename="sugestao-compra.csv"
      />
    </div>
  );
}
