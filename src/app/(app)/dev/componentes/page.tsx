"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  DollarSign,
  PackageX,
  TrendingDown,
} from "lucide-react";
import { toast } from "sonner";
import { BadgeClasse } from "@/components/badge-classe";
import { BadgeValidade } from "@/components/badge-validade";
import {
  DataTable,
  type CsvColumn,
  type DataTableColumnDef,
} from "@/components/data-table";
import { Drawer } from "@/components/drawer";
import { KpiCard } from "@/components/kpi-card";
import { ScannerInput } from "@/components/scanner-input";
import { Button } from "@/components/ui/button";
import {
  type AppError,
  formatDate,
  formatQuantity,
  pageQuerySchema,
  type LotRow,
  type Page,
  type PageQuery,
} from "@/lib/contracts";
import { buildMockLots } from "@/lib/ui/mocks/products";

function addDays(baseIso: string, delta: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + delta)).toISOString().slice(0, 10);
}

const SHOWCASE_TODAY = "2026-12-01";

const SHOWCASE_LOAD_ERROR: AppError = {
  code: "INTERNAL",
  message: "Não foi possível carregar os lotes. Verifique a conexão e tente novamente.",
};

export default function ComponentesShowcasePage() {
  const today = SHOWCASE_TODAY;
  const allLots = useMemo(() => buildMockLots(today), [today]);

  const [kpiLoading, setKpiLoading] = useState(false);
  const [tableStateMode, setTableStateMode] = useState<"data" | "loading" | "empty" | "error">("data");
  const [selectedLot, setSelectedLot] = useState<LotRow | null>(null);
  const [lastScanned, setLastScanned] = useState<string | null>(null);

  const [query, setQuery] = useState<PageQuery>({
    page: 1,
    pageSize: 10,
    sort: [{ id: "days_to_expiry", desc: false }],
    q: undefined,
  });

  const pagedLots: Page<LotRow> = useMemo(() => {
    if (tableStateMode === "empty") {
      return { rows: [], total: 0, page: 1, pageSize: query.pageSize };
    }

    let filtered = [...allLots];
    if (query.q) {
      const q = query.q.toLowerCase();
      filtered = filtered.filter(
        (l) =>
          l.product_name.toLowerCase().includes(q) ||
          l.lot_number.toLowerCase().includes(q) ||
          (l.product_ean ?? "").includes(q),
      );
    }

    const activeSort = query.sort[0];
    if (activeSort) {
      filtered.sort((a, b) => {
        const key = activeSort.id as keyof LotRow;
        const av = a[key];
        const bv = b[key];
        if (typeof av === "number" && typeof bv === "number") {
          return activeSort.desc ? bv - av : av - bv;
        }
        return activeSort.desc
          ? String(bv ?? "").localeCompare(String(av ?? ""), "pt-BR")
          : String(av ?? "").localeCompare(String(bv ?? ""), "pt-BR");
      });
    }

    const start = (query.page - 1) * query.pageSize;
    return {
      rows: filtered.slice(start, start + query.pageSize),
      total: filtered.length,
      page: query.page,
      pageSize: query.pageSize,
    };
  }, [allLots, query, tableStateMode]);

  const columns: DataTableColumnDef<LotRow>[] = useMemo(
    () => [
      {
        accessorKey: "product_name",
        header: "Produto",
        cell: ({ row }) => (
          <div>
            <p className="font-medium text-foreground">{row.original.product_name}</p>
            <p className="font-mono text-xs text-muted-foreground">
              {row.original.product_ean ?? "Sem EAN"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "lot_number",
        header: "Lote",
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium">
            {row.original.lot_number}
          </span>
        ),
      },
      {
        accessorKey: "classification",
        header: "Classificação",
        cell: ({ row }) => (
          <BadgeClasse
            classification={row.original.classification}
            controlledList={row.original.classification === "controlled" ? "B1" : undefined}
          />
        ),
      },
      {
        accessorKey: "days_to_expiry",
        header: "Validade",
        cell: ({ row }) => (
          <BadgeValidade
            expiresOn={row.original.expires_on}
            today={today}
            showDate
          />
        ),
      },
      {
        accessorKey: "balance",
        header: "Saldo",
        cell: ({ row }) => (
          <span className="font-medium tabular">
            {formatQuantity(row.original.balance)} un.
          </span>
        ),
      },
      {
        accessorKey: "location",
        header: "Local",
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground">
            {row.original.location ?? "—"}
          </span>
        ),
      },
    ],
    [today],
  );

  const csvColumns: CsvColumn<LotRow>[] = [
    { header: "Produto", accessor: (r) => r.product_name },
    { header: "EAN", accessor: (r) => r.product_ean ?? "" },
    { header: "Lote", accessor: (r) => r.lot_number },
    { header: "Validade", accessor: (r) => formatDate(r.expires_on) },
    { header: "Saldo", accessor: (r) => r.balance },
    { header: "Local", accessor: (r) => r.location ?? "" },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Vitrine de Componentes Base (F1-T3-02)
          </h1>
          <p className="text-sm text-muted-foreground">
            Estados visuais, acessibilidade, validade e tokens do Farmácia Brito ERP.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setKpiLoading((v) => !v)}
        >
          {kpiLoading ? "Mostrar valores KPI" : "Simular skeleton KPI"}
        </Button>
      </div>

      {/* KPIs */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
          KpiCard
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            index={0}
            title="Valor em estoque"
            value={148320.5}
            format="currency"
            subtitle="Custo médio ponderado"
            icon={DollarSign}
            loading={kpiLoading}
          />
          <KpiCard
            index={1}
            title="Vencendo em 30 dias"
            value={14}
            format="integer"
            subtitle="Lotes em faixa crítica"
            icon={CalendarClock}
            tone="warning"
            loading={kpiLoading}
          />
          <KpiCard
            index={2}
            title="Perdas do mês"
            value={1290.4}
            format="currency"
            subtitle="Avarias e vencimentos"
            icon={TrendingDown}
            tone="danger"
            loading={kpiLoading}
          />
          <KpiCard
            index={3}
            title="Rupturas"
            value={5}
            format="integer"
            subtitle="Abaixo do estoque mínimo"
            icon={PackageX}
            tone="danger"
            loading={kpiLoading}
          />
        </div>
      </section>

      {/* Badges */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm">
          <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
            BadgeValidade (4 faixas + vence hoje)
          </h2>
          <div className="flex flex-wrap gap-2">
            <BadgeValidade expiresOn={addDays(today, -5)} today={today} showDate />
            <BadgeValidade expiresOn={today} today={today} showDate />
            <BadgeValidade expiresOn={addDays(today, 12)} today={today} showDate />
            <BadgeValidade expiresOn={addDays(today, 45)} today={today} showDate />
            <BadgeValidade expiresOn={addDays(today, 180)} today={today} showDate />
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm">
          <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
            BadgeClasse (classificação regulatória)
          </h2>
          <div className="flex flex-wrap gap-2">
            <BadgeClasse classification="free" />
            <BadgeClasse classification="red_label" />
            <BadgeClasse classification="controlled" controlledList="B1" />
            <BadgeClasse classification="controlled" controlledList="C1" />
            <BadgeClasse classification="antimicrobial" />
            <BadgeClasse classification="glp1" />
          </div>
        </div>
      </section>

      {/* ScannerInput */}
      <section className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
            ScannerInput (leitor USB + validação EAN)
          </h2>
          {lastScanned && (
            <span className="font-mono text-xs text-expiry-ok">
              Última leitura: {lastScanned}
            </span>
          )}
        </div>
        <ScannerInput
          onScan={(ean, meta) => {
            setLastScanned(`${ean} (${meta.source})`);
            toast.success(`EAN válido lido (${meta.source}): ${ean}`);
          }}
          onInvalidScan={(_raw, msg) => {
            toast.error(msg);
          }}
        />
        <p className="text-xs text-muted-foreground">
          Teste com EAN válido <code className="font-mono">7891234567895</code> ou inválido{" "}
          <code className="font-mono">7891234567890</code>.
        </p>
      </section>

      {/* DataTable + Drawer */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
            DataTable + Drawer lateral
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={tableStateMode === "data" ? "default" : "outline"}
              onClick={() => setTableStateMode("data")}
            >
              Com dados
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tableStateMode === "loading" ? "default" : "outline"}
              onClick={() => setTableStateMode("loading")}
            >
              Skeleton
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tableStateMode === "empty" ? "default" : "outline"}
              onClick={() => setTableStateMode("empty")}
            >
              Estado vazio
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tableStateMode === "error" ? "default" : "outline"}
              onClick={() => setTableStateMode("error")}
            >
              Falha
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setSelectedLot(allLots[1] ?? null)}
            >
              Abrir Drawer
            </Button>
          </div>
        </div>

        <DataTable
          storageKey="showcase-lots"
          columns={columns}
          data={pagedLots}
          query={query}
          onQueryChange={(next) => {
            const parsed = pageQuerySchema.safeParse(next);
            if (!parsed.success) {
              toast.error("Filtro inválido. Confira a busca e tente de novo.");
              return;
            }
            setQuery(parsed.data);
          }}
          loading={tableStateMode === "loading"}
          // Com TanStack Query: error={q.isError ? errorMessage(q.error) : null} e onRetry={() => q.refetch()}
          // (errorMessage/unwrapResult em @/lib/ui/action-error). Aqui simulamos um ActionResult de falha.
          error={tableStateMode === "error" ? SHOWCASE_LOAD_ERROR.message : null}
          onRetry={() => setTableStateMode("data")}
          searchPlaceholder="Buscar por produto, lote ou EAN..."
          csvColumns={csvColumns}
          csvFilename="lotes-vitrine.csv"
          getRowId={(row) => row.lot_id}
          onRowClick={(row) => setSelectedLot(row)}
          rowActionLabel={(row) => `Ver detalhes do lote ${row.lot_number}`}
          emptyTitle="Nenhum lote encontrado"
          emptyDescription="Não há lotes correspondentes aos filtros aplicados."
          emptyAction={{
            label: "Restaurar dados",
            onClick: () => {
              setTableStateMode("data");
              setQuery({ page: 1, pageSize: 10, sort: [], q: undefined });
            },
          }}
        />
      </section>

      <Drawer
        open={selectedLot !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedLot(null);
        }}
        title={selectedLot?.product_name ?? "Detalhes do lote"}
        description={
          selectedLot
            ? `Lote ${selectedLot.lot_number} · EAN ${selectedLot.product_ean ?? "—"}`
            : undefined
        }
        footer={
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedLot(null)}
            >
              Fechar (Esc)
            </Button>
          </div>
        }
      >
        {selectedLot && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <BadgeValidade
                expiresOn={selectedLot.expires_on}
                today={today}
                showDate
              />
              <BadgeClasse classification={selectedLot.classification} />
            </div>

            <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/30 p-3 tabular">
              <div>
                <dt className="text-xs text-muted-foreground">Saldo atual</dt>
                <dd className="font-semibold">
                  {formatQuantity(selectedLot.balance)} unidades
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Localização</dt>
                <dd className="font-semibold">{selectedLot.location ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Validade</dt>
                <dd className="font-medium">{formatDate(selectedLot.expires_on)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Número do lote</dt>
                <dd className="font-mono font-medium">{selectedLot.lot_number}</dd>
              </div>
            </dl>

            {selectedLot.expiry_status === "expired" && (
              <div className="flex items-start gap-2 rounded-lg border border-expiry-expired-border bg-expiry-expired-bg p-3 text-xs text-expiry-expired">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <p>
                  Lote vencido: bloqueado automaticamente para venda pelo sistema FEFO.
                </p>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
