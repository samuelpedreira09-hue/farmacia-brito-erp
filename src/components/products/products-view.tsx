"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Pill, Plus } from "lucide-react";
import {
  PRODUCT_CLASS_LABEL,
  formatBRL,
  formatQuantity,
  productClassSchema,
  type PageQuery,
  type ProductClass,
  type ProductRow,
} from "@/lib/contracts";
import { BadgeClasse } from "@/components/badge-classe";
import { BadgeValidade } from "@/components/badge-validade";
import { DataTable, type DataTableColumnDef } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/ui/action-error";
import { actionQuery } from "@/lib/ui/queries";
import { useSession } from "@/lib/ui/use-session";
import { cn } from "@/lib/utils";
import { qFromParam } from "@/lib/ui/url-query";
import { ProductDrawer } from "./product-drawer";

type ActiveFilter = "active" | "inactive" | "all";
const EMPTY_PAGE = { rows: [] as ProductRow[], total: 0, page: 1, pageSize: 25 };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const columns: DataTableColumnDef<ProductRow>[] = [
  {
    accessorKey: "name",
    header: "Produto",
    cell: ({ row }) => (
      <div className="min-w-0">
        <p className="truncate font-medium text-foreground">
          {row.original.name}
          {!row.original.active && <span className="ml-2 rounded border border-border bg-muted px-1.5 text-[11px] font-normal text-muted-foreground">Inativo</span>}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {[row.original.active_ingredient, row.original.presentation, row.original.manufacturer_name].filter(Boolean).join(" · ") || "—"}
        </p>
      </div>
    ),
  },
  { accessorKey: "ean", header: "EAN", cell: ({ row }) => <span className="font-mono text-xs">{row.original.ean ?? "—"}</span> },
  {
    accessorKey: "classification",
    header: "Classe",
    cell: ({ row }) => <BadgeClasse classification={row.original.classification} controlledList={row.original.controlled_list} />,
  },
  {
    accessorKey: "sellable_balance",
    header: "Saldo vendável",
    cell: ({ row }) => (
      <span className={cn("tabular", row.original.below_min && "font-semibold text-expiry-critical")}>
        {formatQuantity(row.original.sellable_balance)}
        {row.original.below_min && <span className="ml-1 text-xs font-normal">(mín. {formatQuantity(row.original.min_stock)})</span>}
      </span>
    ),
  },
  {
    accessorKey: "next_expiry",
    header: "Próx. validade",
    cell: ({ row }) => (row.original.next_expiry ? <BadgeValidade expiresOn={row.original.next_expiry} /> : <span className="text-muted-foreground">—</span>),
  },
  {
    accessorKey: "sale_price",
    header: "Preço",
    cell: ({ row }) => <span className="tabular">{row.original.sale_price !== null ? formatBRL(row.original.sale_price) : "—"}</span>,
  },
  { accessorKey: "location", header: "Local", cell: ({ row }) => row.original.location ?? "—" },
];

export function ProductsView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const session = useSession();
  const canCreate = session.data ? session.data.profile.role !== "clerk" : false;

  const urlQ = qFromParam(searchParams.get("q"));
  const [query, setQuery] = useState<PageQuery>({ page: 1, pageSize: 25, sort: [{ id: "name", desc: false }], q: urlQ });
  // ?q= (ex.: produto escolhido na paleta Ctrl+K) muda com a tela montada → aplica e volta à página 1.
  const [prevUrlQ, setPrevUrlQ] = useState(urlQ);
  if (prevUrlQ !== urlQ) {
    setPrevUrlQ(urlQ);
    setQuery((q) => ({ ...q, q: urlQ, page: 1 }));
  }
  const [classes, setClasses] = useState<ProductClass[]>([]);
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>("active");
  const [belowMin, setBelowMin] = useState(searchParams.get("below_min") === "1");

  const idParam = searchParams.get("id");
  const openId: string | "new" | null = idParam === "new" ? "new" : idParam && UUID_RE.test(idParam) ? idParam : null;

  function setOpenId(id: string | "new" | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (id) params.set("id", id);
    else params.delete("id");
    router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
  }

  const input = {
    ...query,
    classification: classes.length ? classes : undefined,
    active: activeFilter === "all" ? undefined : activeFilter === "active",
    below_min: belowMin ? true : undefined,
  };
  const products = useQuery({ ...actionQuery("products.list", input), placeholderData: keepPreviousData });
  const filtered = classes.length > 0 || belowMin || activeFilter !== "active";

  const resetPage = () => setQuery((q) => ({ ...q, page: 1 }));

  return (
    <section className="mx-auto max-w-7xl space-y-5" aria-labelledby="products-title">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
            <Pill className="size-5" />
          </div>
          <div>
            <h1 id="products-title" className="text-xl font-semibold tracking-tight text-foreground">
              Produtos
            </h1>
            <p className="text-sm text-muted-foreground">Cadastro, classificação, preços e saldo vendável por produto.</p>
          </div>
        </div>
        {canCreate && (
          <Button className="h-10" onClick={() => setOpenId("new")}>
            <Plus className="size-4" aria-hidden="true" />
            Novo produto
          </Button>
        )}
      </header>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtros de produtos">
        {productClassSchema.options.map((c) => {
          const on = classes.includes(c);
          return (
            <button
              key={c}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setClasses((prev) => (on ? prev.filter((x) => x !== c) : [...prev, c]));
                resetPage();
              }}
              className={cn(
                "min-h-9 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
                on ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {PRODUCT_CLASS_LABEL[c]}
            </button>
          );
        })}
        <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
        <label className="flex items-center gap-2 text-sm text-foreground">
          <span className="sr-only">Situação</span>
          <select
            value={activeFilter}
            onChange={(e) => {
              setActiveFilter(e.target.value as ActiveFilter);
              resetPage();
            }}
            className="h-9 rounded-lg border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="active">Ativos</option>
            <option value="inactive">Inativos</option>
            <option value="all">Ativos e inativos</option>
          </select>
        </label>
        <label className="flex min-h-9 items-center gap-2 rounded-full border border-border bg-card px-3 text-sm text-foreground">
          <input
            type="checkbox"
            checked={belowMin}
            onChange={(e) => {
              setBelowMin(e.target.checked);
              resetPage();
            }}
            className="size-4 accent-primary"
          />
          Abaixo do mínimo
        </label>
        {filtered && (
          <button
            type="button"
            onClick={() => {
              setClasses([]);
              setBelowMin(false);
              setActiveFilter("active");
              resetPage();
            }}
            className="min-h-9 px-2 text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            Limpar filtros
          </button>
        )}
      </div>

      <DataTable
        columns={columns}
        data={products.data ?? EMPTY_PAGE}
        query={query}
        onQueryChange={setQuery}
        loading={products.isPending}
        error={products.isError ? errorMessage(products.error, "Não foi possível carregar os produtos.") : null}
        onRetry={() => void products.refetch()}
        searchPlaceholder="Buscar por nome, princípio ativo ou EAN"
        emptyTitle={filtered || query.q ? "Nenhum produto com esses filtros" : "Nenhum produto cadastrado"}
        emptyDescription={
          filtered || query.q
            ? "Ajuste a busca ou limpe os filtros."
            : "Cadastre o primeiro produto ou importe uma NF-e para criar produtos e lotes de uma vez."
        }
        emptyAction={!filtered && !query.q && canCreate ? { label: "Novo produto", onClick: () => setOpenId("new") } : undefined}
        csvFilename="produtos.csv"
        csvColumns={[
          { header: "Produto", accessor: (r) => r.name },
          { header: "EAN", accessor: (r) => r.ean ?? "" },
          { header: "Classe", accessor: (r) => PRODUCT_CLASS_LABEL[r.classification] },
          { header: "Saldo vendável", accessor: (r) => r.sellable_balance },
          { header: "Mínimo", accessor: (r) => r.min_stock },
          { header: "Preço", accessor: (r) => r.sale_price ?? "" },
        ]}
        getRowId={(r) => r.id}
        onRowClick={(r) => setOpenId(r.id)}
        rowActionLabel={(r) => `Ver detalhes de ${r.name}`}
      />

      <ProductDrawer
        productId={openId}
        onOpenChange={(open) => !open && setOpenId(null)}
        onCreated={(p) => setOpenId(p.id)}
      />
    </section>
  );
}
