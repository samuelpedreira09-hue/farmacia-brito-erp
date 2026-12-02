"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import {
  auditTableSchema,
  formatDateTime,
  type AuditRow,
  type PageQuery,
} from "@/lib/contracts";
import { DataTable, type DataTableColumnDef } from "@/components/data-table";
import { errorMessage } from "@/lib/ui/action-error";
import { maskDateBR, parseDateField } from "@/lib/ui/date-input";
import { actionQuery } from "@/lib/ui/queries";
import { cn } from "@/lib/utils";
import { AuditDrawer } from "./audit-drawer";
import {
  AUDIT_ACTION_LABEL,
  AUDIT_ACTION_STYLE,
  AUDIT_TABLE_LABEL,
  auditFieldLabel,
} from "./audit-labels";

type AuditTable = (typeof auditTableSchema.options)[number];
type ActionFilter = "" | AuditRow["action"];

const EMPTY_PAGE = { rows: [] as AuditRow[], total: 0, page: 1, pageSize: 50 };

const columns: DataTableColumnDef<AuditRow>[] = [
  {
    accessorKey: "changed_at",
    header: "Data/hora",
    cell: ({ row }) => <span className="tabular whitespace-nowrap">{formatDateTime(row.original.changed_at)}</span>,
  },
  {
    accessorKey: "table_name",
    header: "Tabela",
    cell: ({ row }) => (
      <span className="font-medium text-foreground">{AUDIT_TABLE_LABEL[row.original.table_name] ?? row.original.table_name}</span>
    ),
  },
  {
    accessorKey: "action",
    header: "Ação",
    cell: ({ row }) => (
      <span
        className={cn(
          "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
          AUDIT_ACTION_STYLE[row.original.action],
        )}
      >
        {AUDIT_ACTION_LABEL[row.original.action]}
      </span>
    ),
  },
  {
    accessorKey: "changed_by_name",
    header: "Autor",
    cell: ({ row }) => <span className="whitespace-nowrap">{row.original.changed_by_name}</span>,
  },
  {
    accessorKey: "record_id",
    header: "Registro",
    enableSorting: false,
    cell: ({ row }) => (
      <span className="block max-w-40 truncate font-mono text-xs" title={row.original.record_id}>
        {row.original.record_id}
      </span>
    ),
  },
  {
    id: "changed_fields",
    header: "Campos alterados",
    enableSorting: false,
    cell: ({ row }) => {
      const fields = row.original.changed_fields;
      if (!fields.length) return <span className="text-muted-foreground">—</span>;
      const labels = fields.map(auditFieldLabel);
      return (
        <span className="text-xs text-muted-foreground" title={labels.join(", ")}>
          {labels.slice(0, 2).join(", ")}
          {labels.length > 2 ? ` +${labels.length - 2}` : ""}
        </span>
      );
    },
  },
];

export function AuditView() {
  const [query, setQuery] = useState<PageQuery>({ page: 1, pageSize: 50, sort: [{ id: "changed_at", desc: true }] });
  const [table, setTable] = useState<AuditTable | "">("");
  const [action, setAction] = useState<ActionFilter>("");
  const [fromRaw, setFromRaw] = useState("");
  const [toRaw, setToRaw] = useState("");
  const [selected, setSelected] = useState<AuditRow | null>(null);

  const parsedFrom = parseDateField(fromRaw);
  const parsedTo = parseDateField(toRaw);
  const complete = (fromRaw.length === 0 || fromRaw.length === 10) && (toRaw.length === 0 || toRaw.length === 10);
  const outOfOrder =
    parsedFrom.ok && parsedTo.ok && Boolean(parsedFrom.value && parsedTo.value && parsedFrom.value > parsedTo.value);
  const periodError = !complete
    ? null
    : !parsedFrom.ok
      ? `Data inicial — ${parsedFrom.message}`
      : !parsedTo.ok
        ? `Data final — ${parsedTo.message}`
        : outOfOrder
          ? "A data final deve ser igual ou posterior à inicial"
          : null;
  const range = periodError || !parsedFrom.ok || !parsedTo.ok ? {} : { from: parsedFrom.value, to: parsedTo.value };

  const input = {
    ...query,
    tables: table ? [table] : undefined,
    actions: action ? [action] : undefined,
    ...range,
  };
  const audit = useQuery({ ...actionQuery("audit.list", input), placeholderData: keepPreviousData });

  const resetPage = () => setQuery((current) => ({ ...current, page: 1 }));
  const filtered = table !== "" || action !== "" || fromRaw !== "" || toRaw !== "";

  return (
    <section className="mx-auto max-w-7xl space-y-5" aria-labelledby="audit-title">
      <header className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
          <History className="size-5" />
        </div>
        <div>
          <h1 id="audit-title" className="text-xl font-semibold tracking-tight text-foreground">
            Auditoria
          </h1>
          <p className="text-sm text-muted-foreground">
            Trilha imutável de alterações em estoque, preços e permissões — com o antes e o depois de cada registro.
          </p>
        </div>
      </header>

      {periodError && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm font-medium text-destructive">
          {periodError}
        </p>
      )}

      <DataTable
        columns={columns}
        data={audit.data ?? EMPTY_PAGE}
        query={query}
        onQueryChange={setQuery}
        storageKey="admin-audit"
        loading={audit.isPending}
        error={audit.isError ? errorMessage(audit.error, "Não foi possível carregar a auditoria.") : null}
        onRetry={() => void audit.refetch()}
        searchPlaceholder="Buscar por tabela, autor, registro ou valor"
        emptyTitle={filtered || query.q ? "Nenhuma alteração com esses filtros" : "Nenhuma alteração registrada"}
        emptyDescription={
          filtered || query.q
            ? "Ajuste a tabela, a ação ou o período."
            : "A trilha registra automaticamente entradas, vendas, ajustes, preços e permissões."
        }
        csvFilename="auditoria.csv"
        csvColumns={[
          { header: "Data/hora", accessor: (row) => formatDateTime(row.changed_at) },
          { header: "Tabela", accessor: (row) => AUDIT_TABLE_LABEL[row.table_name] ?? row.table_name },
          { header: "Ação", accessor: (row) => AUDIT_ACTION_LABEL[row.action] },
          { header: "Autor", accessor: (row) => row.changed_by_name },
          { header: "Registro", accessor: (row) => row.record_id },
          { header: "Campos alterados", accessor: (row) => row.changed_fields.map(auditFieldLabel).join(", ") },
        ]}
        toolbarExtra={
          <div role="group" aria-label="Filtros de auditoria" className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Tabela"
              value={table}
              onChange={(event) => {
                setTable(event.target.value as AuditTable | "");
                resetPage();
              }}
              className="h-9 rounded-lg border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Todas as tabelas</option>
              {auditTableSchema.options.map((value) => (
                <option key={value} value={value}>
                  {AUDIT_TABLE_LABEL[value] ?? value}
                </option>
              ))}
            </select>
            <select
              aria-label="Ação"
              value={action}
              onChange={(event) => {
                setAction(event.target.value as ActionFilter);
                resetPage();
              }}
              className="h-9 rounded-lg border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Todas as ações</option>
              <option value="INSERT">Inclusão</option>
              <option value="UPDATE">Alteração</option>
              <option value="DELETE">Exclusão</option>
            </select>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={10}
              placeholder="dd/mm/aaaa"
              aria-label="Data inicial"
              value={fromRaw}
              onChange={(event) => {
                setFromRaw(maskDateBR(event.target.value));
                resetPage();
              }}
              className="h-9 w-28 rounded-lg border border-input bg-background px-2 text-sm tabular placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <span className="text-xs text-muted-foreground">até</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={10}
              placeholder="dd/mm/aaaa"
              aria-label="Data final"
              value={toRaw}
              onChange={(event) => {
                setToRaw(maskDateBR(event.target.value));
                resetPage();
              }}
              className="h-9 w-28 rounded-lg border border-input bg-background px-2 text-sm tabular placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {filtered && (
              <button
                type="button"
                onClick={() => {
                  setTable("");
                  setAction("");
                  setFromRaw("");
                  setToRaw("");
                  resetPage();
                }}
                className="min-h-9 px-2 text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
              >
                Limpar filtros
              </button>
            )}
          </div>
        }
        getRowId={(row) => String(row.id)}
        onRowClick={(row) => setSelected(row)}
        rowActionLabel={(row) => `Ver alteração em ${AUDIT_TABLE_LABEL[row.table_name] ?? row.table_name}`}
      />

      <AuditDrawer row={selected} onClose={() => setSelected(null)} />
    </section>
  );
}
