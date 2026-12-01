"use client";

import { useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  flexRender,
  type ColumnVisibilityState,
  type RowData,
  type SortingState,
} from "@tanstack/react-table";
import {
  getCoreRowModel,
  useLegacyTable,
  type LegacyColumnDef,
} from "@tanstack/react-table/legacy";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  RotateCw,
  Rows3,
  Search,
  Trash2,
} from "lucide-react";
import { pageQuerySchema, type Page, type PageQuery } from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type TableDensity = "comfortable" | "compact";

export interface SavedTablePreset {
  id: string;
  name: string;
  q?: string;
  sort: PageQuery["sort"];
}

interface StoredTablePrefs {
  density?: TableDensity;
  columnVisibility?: ColumnVisibilityState;
  presets?: SavedTablePreset[];
}

const EMPTY_PREFS: StoredTablePrefs = {};
const PREFS_EVENT = "fb:table-prefs-change";
const prefsCache = new Map<string, { raw: string | null; value: StoredTablePrefs }>();

function subscribePrefs(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(PREFS_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(PREFS_EVENT, callback);
  };
}

function getPrefsSnapshot(prefsKey: string | null): StoredTablePrefs {
  if (!prefsKey || typeof window === "undefined") return EMPTY_PREFS;
  try {
    const raw = window.localStorage.getItem(prefsKey);
    const cached = prefsCache.get(prefsKey);
    if (cached && cached.raw === raw) {
      return cached.value;
    }
    const parsed = raw ? (JSON.parse(raw) as StoredTablePrefs) : EMPTY_PREFS;
    prefsCache.set(prefsKey, { raw, value: parsed });
    return parsed;
  } catch {
    return EMPTY_PREFS;
  }
}

export interface CsvColumn<T> {
  header: string;
  accessor: (row: T) => string | number | boolean | null | undefined;
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[;"\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent<T>(
  columns: CsvColumn<T>[],
  rows: T[],
): string {
  const headerLine = columns.map((col) => escapeCsvCell(col.header)).join(";");
  const dataLines = rows.map((row) =>
    columns.map((col) => escapeCsvCell(col.accessor(row))).join(";"),
  );
  return `\uFEFF${[headerLine, ...dataLines].join("\r\n")}`;
}

/** Limite do termo de busca: mesmo `max(100)` de `pageQuerySchema.q`. */
export const SEARCH_MAX_LENGTH = 100;

const SEARCH_TOO_LONG_MESSAGE = `A busca aceita no máximo ${SEARCH_MAX_LENGTH} caracteres.`;

/** Converte a falha do pageQuerySchema numa mensagem pt-BR curta para o usuário. */
function pageQueryErrorMessage(issues: { path: PropertyKey[] }[]): string {
  if (issues.some((issue) => issue.path[0] === "q")) return SEARCH_TOO_LONG_MESSAGE;
  return "Não foi possível aplicar o filtro. Recarregue a página e tente de novo.";
}

export type DataTableColumnDef<T extends RowData> = LegacyColumnDef<T, unknown>;

export interface DataTableProps<T extends RowData> {
  columns: DataTableColumnDef<T>[];
  data: Page<T>;
  query: PageQuery;
  onQueryChange: (next: PageQuery) => void;
  storageKey?: string;
  loading?: boolean;
  /** Mensagem pt-BR de falha ao carregar (ex.: ActionResult { ok: false }). Tem prioridade sobre o estado vazio. */
  error?: string | null;
  /** Ação do botão "Tentar novamente" no estado de erro. */
  onRetry?: () => void;
  searchPlaceholder?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: {
    label: string;
    onClick: () => void;
  };
  csvColumns?: CsvColumn<T>[];
  csvFilename?: string;
  toolbarExtra?: ReactNode;
  onRowClick?: (row: T) => void;
  /** Nome acessível do botão de ação da linha (ex.: "Ver detalhes do lote L123"). */
  rowActionLabel?: (row: T) => string;
  getRowId?: (row: T, index: number) => string;
  className?: string;
}

export function DataTable<T extends RowData>({
  columns,
  data,
  query,
  onQueryChange,
  storageKey,
  loading = false,
  error = null,
  onRetry,
  searchPlaceholder = "Filtrar nesta tabela...",
  emptyTitle = "Nenhum registro encontrado",
  emptyDescription = "Tente ajustar os filtros ou cadastrar um novo item.",
  emptyAction,
  csvColumns,
  csvFilename = "exportacao.csv",
  toolbarExtra,
  onRowClick,
  rowActionLabel,
  getRowId,
  className,
}: DataTableProps<T>) {
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  const [presetsMenuOpen, setPresetsMenuOpen] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [searchDraft, setSearchDraft] = useState(query.q ?? "");
  const [prevQueryQ, setPrevQueryQ] = useState(query.q);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchErrorId = useId();

  if (prevQueryQ !== query.q) {
    setPrevQueryQ(query.q);
    setSearchDraft(query.q ?? "");
  }

  const prefsKey = storageKey ? `fb:table:${storageKey}` : null;
  const prefs = useSyncExternalStore(
    subscribePrefs,
    () => getPrefsSnapshot(prefsKey),
    () => EMPTY_PREFS,
  );

  const density: TableDensity =
    prefs.density === "compact" ? "compact" : "comfortable";
  const columnVisibility: ColumnVisibilityState = prefs.columnVisibility ?? {};
  const presets: SavedTablePreset[] = prefs.presets ?? [];

  const persistPrefs = (next: StoredTablePrefs) => {
    if (!prefsKey) return;
    try {
      const merged: StoredTablePrefs = {
        density,
        columnVisibility,
        presets,
        ...next,
      };
      const raw = JSON.stringify(merged);
      window.localStorage.setItem(prefsKey, raw);
      prefsCache.set(prefsKey, { raw, value: merged });
      window.dispatchEvent(new Event(PREFS_EVENT));
    } catch {
      // Ignore storage errors
    }
  };

  /** Só emite PageQuery válido no contrato; se falhar, não emite e mostra o erro inline. */
  const emitQuery = (next: PageQuery) => {
    const parsed = pageQuerySchema.safeParse(next);
    if (!parsed.success) {
      setSearchError(pageQueryErrorMessage(parsed.error.issues));
      return;
    }
    setSearchError(null);
    onQueryChange(parsed.data);
  };

  const sorting: SortingState = useMemo(
    () => query.sort.map((s) => ({ id: s.id, desc: s.desc })),
    [query.sort],
  );

  const table = useLegacyTable({
    data: data.rows,
    columns,
    getRowId,
    state: {
      sorting,
      columnVisibility,
    },
    manualPagination: true,
    manualSorting: true,
    pageCount: Math.max(1, Math.ceil(data.total / data.pageSize)),
    onSortingChange: (updater) => {
      const nextSorting =
        typeof updater === "function" ? updater(sorting) : updater;
      emitQuery({
        ...query,
        page: 1,
        sort: nextSorting.map((s) => ({ id: s.id, desc: s.desc })),
      });
    },
    onColumnVisibilityChange: (updater) => {
      const nextVis =
        typeof updater === "function" ? updater(columnVisibility) : updater;
      persistPrefs({ columnVisibility: nextVis });
    },
    getCoreRowModel: getCoreRowModel(),
  });

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const rowCount = data.rows.length;
  const firstRowNumber = (data.page - 1) * data.pageSize + 1;
  // Página fora do intervalo (ex.: dados mudaram e a página atual ficou vazia).
  const pageOutOfRange = !loading && !error && rowCount === 0 && data.total > 0;
  const footerText =
    error || loading
      ? null
      : data.total === 0
        ? "0 registros"
        : rowCount === 0
          ? `Nenhum registro nesta página · ${data.total} no total`
          : `Mostrando ${firstRowNumber}–${firstRowNumber + rowCount - 1} de ${data.total}`;
  const visibleLeafColumns = table.getVisibleLeafColumns();
  const hasRowAction = Boolean(onRowClick);
  const columnCount = Math.max(1, visibleLeafColumns.length + (hasRowAction ? 1 : 0));

  const handleExportCsv = () => {
    const colsToExport: CsvColumn<T>[] =
      csvColumns ??
      visibleLeafColumns.map((col) => ({
        header:
          typeof col.columnDef.header === "string"
            ? col.columnDef.header
            : col.id,
        accessor: (row) => {
          const record = row as Record<string, unknown>;
          const val = record[col.id];
          return val as string | number | boolean | null | undefined;
        },
      }));

    const csv = buildCsvContent(colsToExport, data.rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = csvFilename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSavePreset = () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    const nextPresets: SavedTablePreset[] = [
      ...presets.filter((p) => p.name !== trimmed),
      {
        id: `${Date.now()}`,
        name: trimmed,
        q: query.q,
        sort: query.sort,
      },
    ];
    setPresetName("");
    persistPrefs({ presets: nextPresets });
  };

  const handleDeletePreset = (id: string) => {
    const nextPresets = presets.filter((p) => p.id !== id);
    persistPrefs({ presets: nextPresets });
  };

  const rowHeight =
    density === "compact"
      ? "var(--row-h-compact)"
      : "var(--row-h-comfortable)";

  return (
    <div
      data-slot="data-table"
      className={cn(
        "rounded-xl border border-border bg-card text-card-foreground shadow-sm",
        className,
      )}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            emitQuery({
              ...query,
              page: 1,
              q: searchDraft.trim() || undefined,
            });
          }}
          className="relative flex min-w-56 flex-1 max-w-sm items-center"
        >
          <Search
            className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchDraft}
            maxLength={SEARCH_MAX_LENGTH}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text");
              const el = e.currentTarget;
              const start = el.selectionStart ?? searchDraft.length;
              const end = el.selectionEnd ?? searchDraft.length;
              const combined = searchDraft.slice(0, start) + pasted + searchDraft.slice(end);
              if (combined.length <= SEARCH_MAX_LENGTH) return;
              e.preventDefault();
              setSearchDraft(combined.slice(0, SEARCH_MAX_LENGTH));
              setSearchError(
                `${SEARCH_TOO_LONG_MESSAGE} O texto colado tinha ${combined.length} e foi cortado.`,
              );
            }}
            onChange={(e) => {
              const next = e.target.value.slice(0, SEARCH_MAX_LENGTH);
              setSearchDraft(next);
              setSearchError(null);
              if (next === "" && query.q) {
                emitQuery({ ...query, page: 1, q: undefined });
              }
            }}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            aria-invalid={searchError ? true : undefined}
            aria-describedby={searchError ? searchErrorId : undefined}
            className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
          {searchError && (
            <p
              id={searchErrorId}
              role="alert"
              data-slot="table-search-error"
              className="absolute top-full left-0 z-10 mt-1 rounded-md border border-destructive/40 bg-popover px-2 py-1 text-xs font-medium text-destructive shadow-sm"
            >
              {searchError}
            </p>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-1.5">
          {toolbarExtra}

          {/* Densidade */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const next: TableDensity =
                density === "comfortable" ? "compact" : "comfortable";
              persistPrefs({ density: next });
            }}
            title={
              density === "comfortable"
                ? "Mudar para densidade compacta"
                : "Mudar para densidade confortável"
            }
          >
            <Rows3 className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">
              {density === "comfortable" ? "Confortável" : "Compacta"}
            </span>
          </Button>

          {/* Filtros salvos */}
          {storageKey && (
            <div className="relative">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-expanded={presetsMenuOpen}
                onClick={() => {
                  setPresetsMenuOpen((v) => !v);
                  setColumnsMenuOpen(false);
                }}
              >
                <Bookmark className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Filtros</span>
                {presets.length > 0 && (
                  <span className="rounded bg-muted px-1 text-[11px] tabular">
                    {presets.length}
                  </span>
                )}
              </Button>
              {presetsMenuOpen && (
                <div className="absolute right-0 z-20 mt-1.5 w-64 rounded-lg border border-border bg-popover p-2.5 text-popover-foreground shadow-md">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Filtros salvos
                  </p>
                  <div className="mt-2 flex gap-1.5">
                    <input
                      type="text"
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      placeholder="Nome do filtro..."
                      className="h-8 flex-1 rounded-md border border-input bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      onClick={handleSavePreset}
                      aria-label="Salvar filtro atual"
                      title="Salvar filtro atual"
                    >
                      <BookmarkPlus className="size-3.5" />
                    </Button>
                  </div>
                  <div className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                    {presets.length === 0 ? (
                      <p className="py-2 text-center text-xs text-muted-foreground">
                        Nenhum filtro salvo.
                      </p>
                    ) : (
                      presets.map((preset) => (
                        <div
                          key={preset.id}
                          className="flex items-center justify-between gap-1 rounded-md px-2 py-1 text-xs hover:bg-muted"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              emitQuery({
                                ...query,
                                page: 1,
                                q: preset.q,
                                sort: preset.sort,
                              });
                              setPresetsMenuOpen(false);
                            }}
                            className="flex-1 truncate text-left font-medium"
                          >
                            {preset.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePreset(preset.id)}
                            aria-label={`Remover filtro ${preset.name}`}
                            className="rounded p-1 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="size-3" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Colunas configuráveis */}
          <div className="relative">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-expanded={columnsMenuOpen}
              onClick={() => {
                setColumnsMenuOpen((v) => !v);
                setPresetsMenuOpen(false);
              }}
            >
              <Columns3 className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Colunas</span>
            </Button>
            {columnsMenuOpen && (
              <div className="absolute right-0 z-20 mt-1.5 w-52 rounded-lg border border-border bg-popover p-2 text-popover-foreground shadow-md">
                <p className="px-1.5 pb-1.5 text-xs font-semibold text-muted-foreground">
                  Exibir colunas
                </p>
                <div className="space-y-1">
                  {table
                    .getAllLeafColumns()
                    .filter((col) => col.getCanHide())
                    .map((col) => (
                      <label
                        key={col.id}
                        className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-muted"
                      >
                        <input
                          type="checkbox"
                          checked={col.getIsVisible()}
                          onChange={col.getToggleVisibilityHandler()}
                          className="size-3.5 rounded border-input accent-primary"
                        />
                        <span className="truncate">
                          {typeof col.columnDef.header === "string"
                            ? col.columnDef.header
                            : col.id}
                        </span>
                      </label>
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* Exportar CSV */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={loading || Boolean(error) || data.rows.length === 0}
          >
            <Download className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Exportar CSV</span>
          </Button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm tabular">
          <thead className="border-b border-border bg-muted/40 text-xs font-medium text-muted-foreground">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const sorted = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      className="px-3 py-2.5 font-medium whitespace-nowrap select-none"
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          )}
                          {sorted === "asc" ? (
                            <ArrowUp className="size-3.5 text-primary" aria-hidden="true" />
                          ) : sorted === "desc" ? (
                            <ArrowDown className="size-3.5 text-primary" aria-hidden="true" />
                          ) : (
                            <ArrowUpDown className="size-3.5 opacity-40" aria-hidden="true" />
                          )}
                        </button>
                      ) : (
                        flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )
                      )}
                    </th>
                  );
                })}
                {hasRowAction && (
                  <th scope="col" className="w-px px-3 py-2.5 text-right font-medium whitespace-nowrap">
                    <span className="sr-only">Ações</span>
                  </th>
                )}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              Array.from({ length: 5 }).map((_, rowIdx) => (
                <tr
                  key={`skeleton-${rowIdx}`}
                  data-slot="table-skeleton-row"
                  style={{ height: rowHeight }}
                >
                  {visibleLeafColumns.map((col) => (
                    <td key={`${col.id}-${rowIdx}`} className="px-3 py-1.5">
                      <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
                    </td>
                  ))}
                  {hasRowAction && <td className="px-3 py-1.5" />}
                </tr>
              ))
            ) : error ? (
              <tr>
                <td colSpan={columnCount} className="px-4 py-10 text-center">
                  <div data-slot="table-error-state" className="mx-auto max-w-sm space-y-2">
                    <p role="alert" className="flex items-center justify-center gap-2 text-sm font-medium text-destructive">
                      <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                      {error}
                    </p>
                    {onRetry && (
                      <div className="pt-2">
                        <Button type="button" size="sm" variant="outline" onClick={onRetry}>
                          <RotateCw className="size-3.5" aria-hidden="true" />
                          Tentar novamente
                        </Button>
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            ) : pageOutOfRange ? (
              <tr>
                <td colSpan={columnCount} className="px-4 py-10 text-center">
                  <div data-slot="table-page-out-of-range" className="mx-auto max-w-sm space-y-2">
                    <p className="text-sm font-medium text-foreground">Esta página não tem mais registros</p>
                    <p className="text-xs text-muted-foreground">
                      Os dados mudaram desde a última consulta. Há {data.total} registro(s) em {totalPages} página(s).
                    </p>
                    <div className="pt-2">
                      <Button type="button" size="sm" onClick={() => emitQuery({ ...query, page: totalPages })}>
                        Ir para a última página
                      </Button>
                    </div>
                  </div>
                </td>
              </tr>
            ) : table.getRowModel().rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columnCount}
                  className="px-4 py-10 text-center"
                >
                  <div
                    data-slot="table-empty-state"
                    className="mx-auto max-w-sm space-y-2"
                  >
                    <p className="text-sm font-medium text-foreground">
                      {emptyTitle}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {emptyDescription}
                    </p>
                    {emptyAction && (
                      <div className="pt-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={emptyAction.onClick}
                        >
                          {emptyAction.label}
                        </Button>
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  onClick={
                    onRowClick ? () => onRowClick(row.original) : undefined
                  }
                  style={{ height: rowHeight }}
                  className={cn(
                    "transition-colors hover:bg-muted/40",
                    onRowClick && "cursor-pointer",
                  )}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-3 py-1.5 align-middle">
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </td>
                  ))}
                  {onRowClick && (
                    <td className="px-3 py-1.5 text-right align-middle">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        data-slot="row-action"
                        className="pointer-coarse:size-11"
                        aria-label={rowActionLabel ? rowActionLabel(row.original) : "Ver detalhes"}
                        onClick={(event) => {
                          event.stopPropagation();
                          onRowClick(row.original);
                        }}
                      >
                        <ChevronRight className="size-4" aria-hidden="true" />
                      </Button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2.5 text-xs text-muted-foreground">
        <p className="tabular" aria-live="polite">
          {footerText ?? (loading ? "Carregando..." : "Sem dados para exibir")}
        </p>

        <div className="flex items-center gap-2">
          <span className="tabular">
            Página {data.page} de {totalPages}
          </span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Página anterior"
              disabled={loading || Boolean(error) || data.page <= 1}
              onClick={() =>
                emitQuery({
                  ...query,
                  page: Math.max(1, Math.min(totalPages, data.page - 1)),
                })
              }
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Próxima página"
              disabled={loading || Boolean(error) || data.page >= totalPages}
              onClick={() =>
                emitQuery({
                  ...query,
                  page: Math.min(totalPages, data.page + 1),
                })
              }
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
