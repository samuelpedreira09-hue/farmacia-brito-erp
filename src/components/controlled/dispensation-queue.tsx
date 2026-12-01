"use client";

import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Hourglass } from "lucide-react";
import { toast } from "sonner";
import {
  PRESCRIPTION_KIND_LABEL,
  formatBRL,
  formatDateTime,
  formatQuantity,
  type DispensationRow,
  type DispensationStatus,
  type PageQuery,
} from "@/lib/contracts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DataTable, type DataTableColumnDef } from "@/components/data-table";
import { Drawer } from "@/components/drawer";
import { Button } from "@/components/ui/button";
import { errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { actionQuery, invalidateStockViews } from "@/lib/ui/queries";
import { useSession } from "@/lib/ui/use-session";
import { useSingleFlight } from "@/lib/ui/use-single-flight";
import { cn } from "@/lib/utils";

export const STATUS_META: Record<DispensationStatus, { label: string; className: string }> = {
  pending: { label: "Aguardando RT", className: "bg-expiry-critical-bg text-expiry-critical border-expiry-critical-border" },
  finalized: { label: "Finalizada", className: "bg-expiry-ok-bg text-expiry-ok border-expiry-ok-border" },
  cancelled: { label: "Cancelada", className: "bg-muted text-muted-foreground border-border" },
};

function StatusBadge({ status }: { status: DispensationStatus }) {
  const m = STATUS_META[status];
  return <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", m.className)}>{m.label}</span>;
}

const columns: DataTableColumnDef<DispensationRow>[] = [
  { accessorKey: "created_at", header: "Registrada", cell: ({ row }) => <span className="tabular">{formatDateTime(row.original.created_at)}</span> },
  { accessorKey: "patient_name", header: "Paciente" },
  { accessorKey: "prescriber", header: "Prescritor", cell: ({ row }) => <span className="text-xs">{row.original.prescriber}</span> },
  {
    id: "items",
    header: "Itens",
    enableSorting: false,
    cell: ({ row }) => (
      <span className="text-xs">
        {row.original.items.map((i) => `${i.product_name} × ${formatQuantity(i.quantity)}`).join(", ")}
      </span>
    ),
  },
  { accessorKey: "status", header: "Situação", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
];

const STATUS_FILTERS: DispensationStatus[] = ["pending", "finalized", "cancelled"];

export function DispensationQueue() {
  const [query, setQuery] = useState<PageQuery>({ page: 1, pageSize: 25, sort: [] });
  const [statuses, setStatuses] = useState<DispensationStatus[]>([]);
  const [selected, setSelected] = useState<DispensationRow | null>(null);
  const list = useQuery({
    ...actionQuery("dispensation.list", { ...query, status: statuses.length ? statuses : undefined }),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Filtrar por situação" className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((s) => {
          const on = statuses.includes(s);
          return (
            <button
              key={s}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setStatuses((prev) => (on ? prev.filter((x) => x !== s) : [...prev, s]));
                setQuery((q) => ({ ...q, page: 1 }));
              }}
              className={cn(
                "min-h-9 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
                on ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {STATUS_META[s].label}
            </button>
          );
        })}
      </div>
      <DataTable
        columns={columns}
        data={list.data ?? { rows: [], total: 0, page: 1, pageSize: 25 }}
        query={query}
        onQueryChange={setQuery}
        loading={list.isPending}
        error={list.isError ? errorMessage(list.error, "Não foi possível carregar a fila.") : null}
        onRetry={() => void list.refetch()}
        searchPlaceholder="Buscar por paciente, prescritor ou produto"
        emptyTitle={statuses.length || query.q ? "Nenhuma dispensação com esses filtros" : "Fila vazia"}
        emptyDescription="As dispensações registradas na aba “Nova dispensação” aparecem aqui até o RT finalizar."
        getRowId={(r) => r.id}
        onRowClick={setSelected}
        rowActionLabel={(r) => `Ver dispensação de ${r.patient_name}`}
      />
      <DispensationDrawer row={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

export function DispensationDrawer({ row, onClose }: { row: DispensationRow | null; onClose: () => void }) {
  const client = useQueryClient();
  const session = useSession();
  const isRt = session.data?.profile.role === "pharmacist";
  const [confirming, setConfirming] = useState<"finalize" | "cancel" | null>(null);
  const { run: runFinalize } = useSingleFlight();
  const { run: runCancel } = useSingleFlight();

  const done = async (message: string) => {
    toast.success(message);
    setConfirming(null);
    await Promise.all([client.invalidateQueries({ queryKey: ["dispensation"] }), invalidateStockViews(client)]);
    onClose();
  };
  const finalize = useMutation({
    mutationFn: async (id: string) => unwrapResult(await callAction("dispensation.finalize", { dispensation_id: id })),
    onSuccess: (out) => done(`Dispensação finalizada · venda de ${formatBRL(out.sale.total_amount)}`),
  });
  const cancel = useMutation({
    mutationFn: async (id: string) => unwrapResult(await callAction("dispensation.cancel", { dispensation_id: id })),
    onSuccess: () => done("Dispensação cancelada."),
  });

  const pending = row?.status === "pending";
  const active = confirming === "finalize" ? finalize : cancel;

  return (
    <Drawer
      open={row !== null}
      onOpenChange={(open) => {
        if (!open) {
          finalize.reset();
          cancel.reset();
          onClose();
        }
      }}
      title={row ? `Dispensação de ${row.patient_name}` : "Dispensação"}
      description={row ? PRESCRIPTION_KIND_LABEL[row.prescription_kind] : undefined}
      size="lg"
      footer={
        row && pending ? (
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end" data-slot="dispensation-actions">
            <Button variant="outline" className="h-10" onClick={() => setConfirming("cancel")}>
              Cancelar dispensação
            </Button>
            {isRt ? (
              <Button className="h-10" onClick={() => setConfirming("finalize")}>
                Finalizar
              </Button>
            ) : (
              <p className="flex h-10 items-center gap-2 rounded-lg border border-border bg-muted/50 px-3 text-sm text-muted-foreground" data-slot="awaiting-rt">
                <Hourglass className="size-4" aria-hidden="true" />
                Aguardando o RT
              </p>
            )}
          </div>
        ) : undefined
      }
    >
      {row && (
        <div className="space-y-4 text-sm" data-slot="dispensation-detail">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={row.status} />
            <span className="text-muted-foreground">
              Registrada em {formatDateTime(row.created_at)} por {row.created_by_name}
            </span>
          </div>
          {row.finalized_at && (
            <p className="text-muted-foreground">
              Finalizada em {formatDateTime(row.finalized_at)} por {row.finalized_by_name ?? "—"}
            </p>
          )}
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Paciente</dt>
              <dd className="font-medium text-foreground">{row.patient_name}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Prescritor</dt>
              <dd className="text-foreground">{row.prescriber}</dd>
            </div>
          </dl>
          <section aria-labelledby="disp-lots-title">
            <h3 id="disp-lots-title" className="text-sm font-semibold text-foreground">
              Itens e lotes (FEFO)
            </h3>
            <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
              {row.items.map((i, idx) => (
                <li key={`${i.product_name}-${i.lot_number}-${idx}`} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate text-foreground">{i.product_name}</span>
                  <span className="font-mono text-xs">{i.lot_number}</span>
                  <span className="w-14 text-right font-medium tabular">{formatQuantity(i.quantity)}</span>
                </li>
              ))}
            </ul>
          </section>
          {!isRt && pending && <p className="text-xs text-muted-foreground">Só o farmacêutico RT finaliza a dispensação e baixa o estoque.</p>}
        </div>
      )}
      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={confirming === "finalize" ? "Finalizar a dispensação?" : "Cancelar a dispensação?"}
        description={
          confirming === "finalize"
            ? "Baixa o estoque dos lotes listados e registra a venda com o preço do cadastro. Não pode ser desfeito por aqui."
            : "A receita fica registrada, mas nenhum item sai do estoque."
        }
        confirmLabel={confirming === "finalize" ? "Finalizar" : "Cancelar dispensação"}
        cancelLabel="Voltar"
        destructive={confirming === "cancel"}
        pending={active.isPending}
        onConfirm={() => {
          if (!row) return;
          if (confirming === "finalize") void runFinalize(() => finalize.mutateAsync(row.id));
          else void runCancel(() => cancel.mutateAsync(row.id));
        }}
      >
        {active.isError && (
          <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {errorMessage(active.error, "Não foi possível concluir. Tente de novo.")}
          </p>
        )}
      </ConfirmDialog>
    </Drawer>
  );
}
