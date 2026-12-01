import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildCsvContent,
  DataTable,
  type DataTableColumnDef,
} from "@/components/data-table";
import { pageQuerySchema, type Page, type PageQuery } from "@/lib/contracts";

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

describe("DataTable — erro, página fora do intervalo e PageQuery emitido", () => {
  const rows: RowItem[] = Array.from({ length: 10 }, (_, i) => ({
    id: String(i + 1),
    name: `Produto ${i + 1}`,
    balance: i,
  }));

  it("mostra a falha com 'Tentar novamente' em vez do estado vazio", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <DataTable
        columns={columns}
        data={{ rows: [], total: 0, page: 1, pageSize: 10 }}
        query={baseQuery}
        onQueryChange={vi.fn()}
        error="Não foi possível carregar os lotes."
        onRetry={onRetry}
        emptyTitle="Sem lotes"
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível carregar os lotes.");
    expect(screen.queryByText("Sem lotes")).not.toBeInTheDocument();
    expect(screen.queryByText("0 registros")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Próxima página" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("não mostra 'Mostrando 11–10' quando a página ficou sem linhas e leva à última página", async () => {
    const user = userEvent.setup();
    const onQueryChange = vi.fn();
    const query: PageQuery = { ...baseQuery, page: 2 };
    render(
      <DataTable
        columns={columns}
        data={{ rows: [], total: 10, page: 2, pageSize: 10 }}
        query={query}
        onQueryChange={onQueryChange}
      />,
    );

    expect(screen.queryByText(/Mostrando 11/)).not.toBeInTheDocument();
    expect(screen.getByText("Nenhum registro nesta página · 10 no total")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Ir para a última página" }));
    expect(onQueryChange).toHaveBeenLastCalledWith({ ...query, page: 1 });

    await user.click(screen.getByRole("button", { name: "Página anterior" }));
    expect(onQueryChange).toHaveBeenLastCalledWith({ ...query, page: 1 });
  });

  it("mostra o intervalo real da página parcial", () => {
    render(
      <DataTable
        columns={columns}
        data={{ rows: rows.slice(0, 3), total: 13, page: 2, pageSize: 10 }}
        query={{ ...baseQuery, page: 2 }}
        onQueryChange={vi.fn()}
      />,
    );
    expect(screen.getByText("Mostrando 11–13 de 13")).toBeInTheDocument();
  });

  it("emite PageQuery para busca, ordenação e navegação", async () => {
    const user = userEvent.setup();
    const onQueryChange = vi.fn();
    const query: PageQuery = { page: 2, pageSize: 10, sort: [], q: undefined };
    render(
      <DataTable
        columns={columns}
        data={{ rows, total: 35, page: 2, pageSize: 10 }}
        query={query}
        onQueryChange={onQueryChange}
        searchPlaceholder="Buscar produto"
      />,
    );

    await user.type(screen.getByRole("searchbox", { name: "Buscar produto" }), "  dipirona {Enter}");
    expect(onQueryChange).toHaveBeenLastCalledWith({ ...query, page: 1, q: "dipirona" });

    await user.click(screen.getByRole("button", { name: /Produto/ }));
    expect(onQueryChange).toHaveBeenLastCalledWith({
      ...query,
      page: 1,
      sort: [{ id: "name", desc: false }],
    });

    await user.click(screen.getByRole("button", { name: "Próxima página" }));
    expect(onQueryChange).toHaveBeenLastCalledWith({ ...query, page: 3 });

    await user.click(screen.getByRole("button", { name: "Página anterior" }));
    expect(onQueryChange).toHaveBeenLastCalledWith({ ...query, page: 1 });
  });
});

describe("DataTable — PageQuery sempre válido no contrato", () => {
  const page: Page<RowItem> = {
    rows: [{ id: "1", name: "Dipirona 500mg", balance: 42 }],
    total: 35,
    page: 1,
    pageSize: 10,
  };

  it("colar 150 caracteres corta para 100, avisa em pt-BR e emite PageQuery válido", async () => {
    const user = userEvent.setup();
    const onQueryChange = vi.fn();
    render(
      <DataTable
        columns={columns}
        data={page}
        query={baseQuery}
        onQueryChange={onQueryChange}
        searchPlaceholder="Buscar produto"
      />,
    );

    const search = screen.getByRole("searchbox", { name: "Buscar produto" });
    await user.click(search);
    await user.paste("a".repeat(150));

    expect(search).toHaveValue("a".repeat(100));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "A busca aceita no máximo 100 caracteres. O texto colado tinha 150 e foi cortado.",
    );
    expect(search).toHaveAttribute("aria-invalid", "true");

    await user.keyboard("{Enter}");
    expect(onQueryChange).toHaveBeenCalledTimes(1);
    const emitted = onQueryChange.mock.calls[0]?.[0] as PageQuery;
    expect(pageQuerySchema.safeParse(emitted).success).toBe(true);
    expect(emitted.q).toHaveLength(100);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("não emite PageQuery que falha no pageQuerySchema e mostra a mensagem inline", async () => {
    const user = userEvent.setup();
    const onQueryChange = vi.fn();
    // Consumidor passou um q acima do limite (ex.: vindo da URL).
    const invalidQuery = { ...baseQuery, q: "b".repeat(120) } as PageQuery;
    render(
      <DataTable
        columns={columns}
        data={page}
        query={invalidQuery}
        onQueryChange={onQueryChange}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Próxima página" }));
    expect(onQueryChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("A busca aceita no máximo 100 caracteres.");
  });
});
