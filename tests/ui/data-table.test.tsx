import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildCsvContent,
  DataTable,
  type DataTableColumnDef,
} from "@/components/data-table";
import type { Page, PageQuery } from "@/lib/contracts";

afterEach(cleanup);

interface RowItem {
  id: string;
  name: string;
  balance: number;
}

const columns: DataTableColumnDef<RowItem>[] = [
  { accessorKey: "name", header: "Produto" },
  { accessorKey: "balance", header: "Saldo" },
];

const baseQuery: PageQuery = {
  page: 1,
  pageSize: 10,
  sort: [],
};

describe("DataTable", () => {
  it("renderiza estado vazio com botão de ação", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const emptyPage: Page<RowItem> = { rows: [], total: 0, page: 1, pageSize: 10 };

    render(
      <DataTable
        columns={columns}
        data={emptyPage}
        query={baseQuery}
        onQueryChange={vi.fn()}
        emptyTitle="Sem lotes"
        emptyDescription="Cadastre um novo lote."
        emptyAction={{ label: "Nova entrada", onClick: onAction }}
      />,
    );

    expect(screen.getByText("Sem lotes")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Nova entrada" }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("renderiza linhas de skeleton quando loading=true", () => {
    const emptyPage: Page<RowItem> = { rows: [], total: 0, page: 1, pageSize: 10 };

    const { container } = render(
      <DataTable
        columns={columns}
        data={emptyPage}
        query={baseQuery}
        onQueryChange={vi.fn()}
        loading
      />,
    );

    const skeletonRows = container.querySelectorAll("[data-slot='table-skeleton-row']");
    expect(skeletonRows.length).toBe(5);
  });

  it("gera CSV com BOM UTF-8 e separador ponto-e-vírgula", () => {
    const rows: RowItem[] = [
      { id: "1", name: "Dipirona 500mg", balance: 42 },
      { id: "2", name: "Amoxicilina; 500mg", balance: 15 },
    ];

    const csv = buildCsvContent(
      [
        { header: "Produto", accessor: (r) => r.name },
        { header: "Saldo", accessor: (r) => r.balance },
      ],
      rows,
    );

    expect(csv.startsWith("\uFEFFProduto;Saldo\r\n")).toBe(true);
    expect(csv).toContain("Dipirona 500mg;42");
    expect(csv).toContain('"Amoxicilina; 500mg";15');
  });
});

describe("DataTable — ação da linha", () => {
  const rows: RowItem[] = [
    { id: "1", name: "Dipirona 500mg", balance: 42 },
    { id: "2", name: "Amoxicilina 500mg", balance: 15 },
  ];
  const page: Page<RowItem> = { rows, total: 2, page: 1, pageSize: 10 };

  it("expõe um botão focável com nome acessível que abre a linha por Enter e Espaço", async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();

    render(
      <DataTable
        columns={columns}
        data={page}
        query={baseQuery}
        onQueryChange={vi.fn()}
        getRowId={(r) => r.id}
        onRowClick={onRowClick}
        rowActionLabel={(r) => `Ver detalhes de ${r.name}`}
      />,
    );

    const first = screen.getByRole("button", { name: "Ver detalhes de Dipirona 500mg" });
    first.focus();
    await user.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenLastCalledWith(rows[0]);

    const second = screen.getByRole("button", { name: "Ver detalhes de Amoxicilina 500mg" });
    second.focus();
    await user.keyboard(" ");
    expect(onRowClick).toHaveBeenLastCalledWith(rows[1]);
    expect(onRowClick).toHaveBeenCalledTimes(2);
  });

  it("não renderiza coluna de ação sem onRowClick", () => {
    render(
      <DataTable columns={columns} data={page} query={baseQuery} onQueryChange={vi.fn()} />,
    );
    expect(screen.queryByRole("button", { name: /ver detalhes/i })).not.toBeInTheDocument();
  });
});
