"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarClock, PackageMinus } from "lucide-react";
import {
  EXPIRY_STATUS_LABEL,
  expiryStatusSchema,
  formatDate,
  formatQuantity,
  type ExpiryStatus,
  type LotRow,
  type PageQuery,
} from "@/lib/contracts";
import { BadgeClasse } from "@/components/badge-classe";
import { BadgeValidade } from "@/components/badge-validade";
import { DataTable, type DataTableColumnDef } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/ui/action-error";
import { actionQuery } from "@/lib/ui/queries";
import { cn } from "@/lib/utils";
import { LotDrawer, type LotRef } from "./lot-drawer";
import { WriteOffExpiredDialog } from "./write-off-expired-dialog";

const STATUS_ORDER: ExpiryStatus[] = ["expired", "critical", "warning", "ok"];
const STATUS_CHIP: Record<ExpiryStatus, string> = {
  expired: "data-[on=true]:bg-expiry-expired-bg data-[on=true]:text-expiry-expired data-[on=true]:border-expiry-expired-border",
  critical: "data-[on=true]:bg-expiry-critical-bg data-[on=true]:text-expiry-critical data-[on=true]:border-expiry-critical-border",
  warning: "data-[on=true]:bg-expiry-warning-bg data-[on=true]:text-expiry-warning data-[on=true]:border-expiry-warning-border",
  ok: "data-[on=true]:bg-expiry-ok-bg data-[on=true]:text-expiry-ok data-[on=true]:border-expiry-ok-border",
};

/** ?status=expired,critical → ["expired","critical"] (valores inválidos são ignorados). */
export function parseStatusParam(value: string | null): ExpiryStatus[] {
  if (!value) return [];
  const valid = value
    .split(",")
    .map((s) => expiryStatusSchema.safeParse(s.trim()))
    .filter((r) => r.success)
    .map((r) => r.data);
  return STATUS_ORDER.filter((s) => valid.includes(s));
}

/** ?q= da URL → busca válida no contrato (trim, máx. 100). */
export function qFromParam(value: string | null): string | undefined {
  return value?.trim().slice(0, 100) || undefined;
}

const EMPTY_PAGE = { rows: [] as LotRow[], total: 0, page: 1, pageSize: 25 };

const columns: DataTableColumnDef<LotRow>[] = [
  {
    accessorKey: "product_name",
    header: "Produto",
    cell: ({ row }) => (
      <div className="min-w-0">
        <p className="truncate font-medium text-foreground">{row.original.product_name}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {row.original.product_ean && <span className="tabular">{row.original.product_ean}</span>}
          {row.original.classification !== "free" && <BadgeClasse classification={row.original.classification} />}
        </div>
      </div>
    ),
  },
  { accessorKey: "lot_number", header: "Lote", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
  {
    accessorKey: "expires_on",
    header: "Validade",
    cell: ({ row }) => <BadgeValidade expiresOn={row.original.expires_on} showDate />,
  },
  {
    accessorKey: "balance",
    header: "Saldo",
    cell: ({ row }) => <span className="tabular">{formatQuantity(row.original.balance)}</span>,
  },
  { accessorKey: "location", header: "Local", cell: ({ row }) => row.original.location ?? "—" },
];

export function LotsView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const statuses = useMemo(() => parseStatusParam(searchParams.get("status")), [searchParams]);
  const urlQ = qFromParam(searchParams.get("q"));
  const [query, setQuery] = useState<PageQuery>({ page: 1, pageSize: 25, sort: [{ id: "expires_on", desc: false }], q: urlQ });
  // ?q= mudou com a tela montada (ex.: outro link de /alertas): aplica a busca e volta à página 1.
  const [prevUrlQ, setPrevUrlQ] = useState(urlQ);
  if (prevUrlQ !== urlQ) {
    setPrevUrlQ(urlQ);
    setQuery((q) => ({ ...q, q: urlQ, page: 1 }));
  }
  const [selected, setSelected] = useState<LotRef | null>(null);
  const [writeOffOpen, setWriteOffOpen] = useState(false);

  const input = { ...query, expiry_status: statuses.length ? statuses : undefined, only_with_balance: true };
  const lots = useQuery({ ...actionQuery("stock.listLots", input), placeholderData: keepPreviousData });

  function toggleStatus(status: ExpiryStatus) {
    const next = statuses.includes(status) ? statuses.filter((s) => s !== status) : [...statuses, status];
    const params = new URLSearchParams(searchParams.toString());
    const ordered = STATUS_ORDER.filter((s) => next.includes(s));
    if (ordered.length) params.set("status", ordered.join(","));
    else params.delete("status");
    setQuery((q) => ({ ...q, page: 1 }));
    router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
  }

  return (
    <section className="mx-auto max-w-7xl space-y-5" aria-labelledby="lots-title">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
            <CalendarClock className="size-5" />
          </div>
          <div>
            <h1 id="lots-title" className="text-xl font-semibold tracking-tight text-foreground">
              Lotes &amp; Validade
            </h1>
            <p className="text-sm text-muted-foreground">Saldos por lote em ordem FEFO (vence primeiro, sai primeiro).</p>
          </div>
        </div>
        <Button variant="destructive" className="h-10" onClick={() => setWriteOffOpen(true)}>
          <PackageMinus className="size-4" aria-hidden="true" />
          Baixar vencidos
        </Button>
      </header>

      <div role="group" aria-label="Filtrar por faixa de validade" className="flex flex-wrap gap-2">
        {STATUS_ORDER.map((status) => {
          const on = statuses.includes(status);
          return (
            <button
              key={status}
              type="button"
              aria-pressed={on}
              data-on={on}
              onClick={() => toggleStatus(status)}
              className={cn(
                "min-h-9 rounded-full border border-border bg-card px-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
                STATUS_CHIP[status],
              )}
            >
              {EXPIRY_STATUS_LABEL[status]}
            </button>
          );
        })}
        {statuses.length > 0 && (
          <button
            type="button"
            onClick={() => {
              const params = new URLSearchParams(searchParams.toString());
              params.delete("status");
              setQuery((q) => ({ ...q, page: 1 }));
              router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
            }}
            className="min-h-9 px-2 text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            Limpar filtros
          </button>
        )}
      </div>

      <DataTable
        columns={columns}
        data={lots.data ?? EMPTY_PAGE}
        query={query}
        onQueryChange={setQuery}
        loading={lots.isPending}
        error={lots.isError ? errorMessage(lots.error, "Não foi possível carregar os lotes.") : null}
        onRetry={() => void lots.refetch()}
        searchPlaceholder="Buscar por produto, EAN ou lote"
        emptyTitle={statuses.length ? "Nenhum lote nesta faixa de validade" : "Nenhum lote com saldo"}
        emptyDescription={
          statuses.length
            ? "Tente outra faixa ou limpe os filtros."
            : "Os lotes aparecem aqui depois da entrada de mercadoria (NF-e ou manual)."
        }
        emptyAction={
          statuses.length
            ? undefined
            : { label: "Registrar entrada", onClick: () => router.push("/estoque/entradas") }
        }
        csvFilename="lotes-validade.csv"
        csvColumns={[
          { header: "Produto", accessor: (r) => r.product_name },
          { header: "EAN", accessor: (r) => r.product_ean ?? "" },
          { header: "Lote", accessor: (r) => r.lot_number },
          { header: "Validade", accessor: (r) => formatDate(r.expires_on) },
          { header: "Faixa", accessor: (r) => EXPIRY_STATUS_LABEL[r.expiry_status] },
          { header: "Saldo", accessor: (r) => r.balance },
        ]}
        getRowId={(r) => r.lot_id}
        onRowClick={(r) => setSelected({ lot_id: r.lot_id, product_id: r.product_id, lot_number: r.lot_number })}
        rowActionLabel={(r) => `Ver extrato do lote ${r.lot_number} de ${r.product_name}`}
      />

      <LotDrawer lot={selected} onOpenChange={(open) => !open && setSelected(null)} />
      <WriteOffExpiredDialog open={writeOffOpen} onOpenChange={setWriteOffOpen} />
    </section>
  );
}
