"use client";

import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, UserRound } from "lucide-react";
import { toast } from "sonner";
import {
  APP_ROLE_LABEL,
  appRoleSchema,
  formatDate,
  type AppRole,
  type InviteUserInput,
  type PageQuery,
  type UpdateUserInput,
  type UserRow,
} from "@/lib/contracts";
import { DataTable, type DataTableColumnDef } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { actionQuery } from "@/lib/ui/queries";
import { cn } from "@/lib/utils";
import { UserDrawer, type UserDrawerState } from "./user-drawer";

type ActiveFilter = "all" | "active" | "inactive";

const EMPTY_PAGE = { rows: [] as UserRow[], total: 0, page: 1, pageSize: 25 };

const ROLE_STYLE: Record<AppRole, string> = {
  admin: "border-primary/40 bg-primary/10 text-primary",
  pharmacist: "border-expiry-ok-border bg-expiry-ok-bg text-expiry-ok",
  clerk: "border-border bg-muted text-muted-foreground",
  stock_keeper: "border-expiry-warning-border bg-expiry-warning-bg text-expiry-warning",
};

const columns: DataTableColumnDef<UserRow>[] = [
  {
    accessorKey: "full_name",
    header: "Usuário",
    cell: ({ row }) => (
      <div className="min-w-0">
        <p className="truncate font-medium text-foreground">{row.original.full_name}</p>
        <p className="truncate text-xs text-muted-foreground">{row.original.email ?? "sem e-mail"}</p>
      </div>
    ),
  },
  {
    accessorKey: "role",
    header: "Papel",
    cell: ({ row }) => (
      <span
        className={cn(
          "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
          ROLE_STYLE[row.original.role],
        )}
      >
        {APP_ROLE_LABEL[row.original.role]}
      </span>
    ),
  },
  {
    accessorKey: "crf_number",
    header: "CRF",
    cell: ({ row }) =>
      row.original.crf_number ? (
        <span className="font-mono text-xs">
          {row.original.crf_number}
          {row.original.crf_uf ? `/${row.original.crf_uf}` : ""}
        </span>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
  {
    accessorKey: "active",
    header: "Situação",
    cell: ({ row }) => (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium",
          row.original.active
            ? "border-expiry-ok-border bg-expiry-ok-bg text-expiry-ok"
            : "border-border bg-muted text-muted-foreground",
        )}
      >
        <span className={cn("size-1.5 rounded-full", row.original.active ? "bg-expiry-ok" : "bg-muted-foreground")} aria-hidden="true" />
        {row.original.active ? "Ativo" : "Inativo"}
      </span>
    ),
  },
  {
    accessorKey: "created_at",
    header: "Desde",
    cell: ({ row }) => <span className="tabular">{formatDate(row.original.created_at)}</span>,
  },
];

export function UsersView() {
  const client = useQueryClient();
  const [query, setQuery] = useState<PageQuery>({ page: 1, pageSize: 25, sort: [{ id: "full_name", desc: false }] });
  const [roleFilter, setRoleFilter] = useState<AppRole | "">("");
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>("all");
  const [drawer, setDrawer] = useState<UserDrawerState>(null);

  const input = {
    ...query,
    roles: roleFilter ? [roleFilter] : undefined,
    active: activeFilter === "all" ? undefined : activeFilter === "active",
  };
  const users = useQuery({ ...actionQuery("users.list", input), placeholderData: keepPreviousData });

  const resetPage = () => setQuery((current) => ({ ...current, page: 1 }));
  const filtered = roleFilter !== "" || activeFilter !== "all";

  async function invite(values: InviteUserInput) {
    const created = unwrapResult(await callAction("users.invite", values));
    toast.success(`Convite enviado para ${created.email ?? values.email}.`);
    setDrawer(null);
    await client.invalidateQueries({ queryKey: ["users"] });
  }

  async function update(values: UpdateUserInput) {
    const updated = unwrapResult(await callAction("users.update", values));
    toast.success(`Dados de ${updated.full_name} atualizados.`);
    setDrawer(null);
    await client.invalidateQueries({ queryKey: ["users"] });
  }

  return (
    <section className="mx-auto max-w-7xl space-y-5" aria-labelledby="users-title">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
            <UserRound className="size-5" />
          </div>
          <div>
            <h1 id="users-title" className="text-xl font-semibold tracking-tight text-foreground">
              Usuários e permissões
            </h1>
            <p className="text-sm text-muted-foreground">
              Quem acessa o sistema, com qual papel e o CRF do farmacêutico responsável técnico.
            </p>
          </div>
        </div>
        <Button className="h-10" onClick={() => setDrawer({ mode: "invite" })}>
          <Plus className="size-4" aria-hidden="true" />
          Convidar usuário
        </Button>
      </header>

      <DataTable
        columns={columns}
        data={users.data ?? EMPTY_PAGE}
        query={query}
        onQueryChange={setQuery}
        storageKey="admin-users"
        loading={users.isPending}
        error={users.isError ? errorMessage(users.error, "Não foi possível carregar os usuários.") : null}
        onRetry={() => void users.refetch()}
        searchPlaceholder="Buscar por nome, e-mail ou CRF"
        emptyTitle={filtered || query.q ? "Nenhum usuário com esses filtros" : "Nenhum usuário cadastrado"}
        emptyDescription={
          filtered || query.q ? "Ajuste o papel/situação ou limpe a busca." : "Envie o primeiro convite para liberar o acesso."
        }
        emptyAction={!filtered && !query.q ? { label: "Convidar usuário", onClick: () => setDrawer({ mode: "invite" }) } : undefined}
        csvFilename="usuarios.csv"
        csvColumns={[
          { header: "Nome", accessor: (row) => row.full_name },
          { header: "E-mail", accessor: (row) => row.email ?? "" },
          { header: "Papel", accessor: (row) => APP_ROLE_LABEL[row.role] },
          { header: "CRF", accessor: (row) => (row.crf_number ? `${row.crf_number}/${row.crf_uf ?? ""}` : "") },
          { header: "Situação", accessor: (row) => (row.active ? "Ativo" : "Inativo") },
        ]}
        toolbarExtra={
          <div role="group" aria-label="Filtros de usuários" className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Papel"
              value={roleFilter}
              onChange={(event) => {
                setRoleFilter(event.target.value as AppRole | "");
                resetPage();
              }}
              className="h-9 rounded-lg border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Todos os papéis</option>
              {appRoleSchema.options.map((role) => (
                <option key={role} value={role}>
                  {APP_ROLE_LABEL[role]}
                </option>
              ))}
            </select>
            <select
              aria-label="Situação"
              value={activeFilter}
              onChange={(event) => {
                setActiveFilter(event.target.value as ActiveFilter);
                resetPage();
              }}
              className="h-9 rounded-lg border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">Ativos e inativos</option>
              <option value="active">Ativos</option>
              <option value="inactive">Inativos</option>
            </select>
            {filtered && (
              <button
                type="button"
                onClick={() => {
                  setRoleFilter("");
                  setActiveFilter("all");
                  resetPage();
                }}
                className="min-h-9 px-2 text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
              >
                Limpar filtros
              </button>
            )}
          </div>
        }
        getRowId={(row) => row.id}
        onRowClick={(row) => setDrawer({ mode: "edit", user: row })}
        rowActionLabel={(row) => `Editar ${row.full_name}`}
      />

      <UserDrawer state={drawer} onClose={() => setDrawer(null)} onInvite={invite} onUpdate={update} />
    </section>
  );
}
