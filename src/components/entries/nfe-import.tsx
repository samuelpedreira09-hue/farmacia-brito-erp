"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FileUp, Loader2, RotateCw } from "lucide-react";
import { formatBRL, formatDateTime, type NfeDraft, type NfeRow, type PageQuery } from "@/lib/contracts";
import { DataTable, type DataTableColumnDef } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { actionQuery } from "@/lib/ui/queries";
import { cn } from "@/lib/utils";
import { NfeReview } from "./nfe-review";

export const MAX_XML_BYTES = 3_000_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_LABEL: Record<NfeRow["status"], { label: string; className: string }> = {
  draft: { label: "Rascunho", className: "bg-expiry-critical-bg text-expiry-critical border-expiry-critical-border" },
  confirmed: { label: "Confirmada", className: "bg-expiry-ok-bg text-expiry-ok border-expiry-ok-border" },
  cancelled: { label: "Cancelada", className: "bg-muted text-muted-foreground border-border" },
};

const columns: DataTableColumnDef<NfeRow>[] = [
  { accessorKey: "number", header: "NF-e", cell: ({ row }) => <span className="tabular">{row.original.number}/{row.original.series}</span> },
  { accessorKey: "supplier_name", header: "Fornecedor" },
  { accessorKey: "issued_at", header: "Emissão", cell: ({ row }) => formatDateTime(row.original.issued_at) },
  { accessorKey: "items_count", header: "Itens", cell: ({ row }) => <span className="tabular">{row.original.items_count}</span> },
  { accessorKey: "total_amount", header: "Total", cell: ({ row }) => <span className="tabular">{formatBRL(row.original.total_amount)}</span> },
  {
    accessorKey: "status",
    header: "Situação",
    cell: ({ row }) => {
      const s = STATUS_LABEL[row.original.status];
      return <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium", s.className)}>{s.label}</span>;
    },
  },
];

/** Lê o arquivo como texto no navegador (o servidor faz o parse). */
export async function readXmlFile(file: File): Promise<string> {
  if (file.size > MAX_XML_BYTES) throw new Error("XML grande demais (máx. 3 MB)");
  if (!/\.xml$/i.test(file.name) && file.type && !/xml/.test(file.type)) throw new Error("Escolha o arquivo XML da NF-e (.xml)");
  return file.text();
}

export function NfeImport() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const client = useQueryClient();
  const nfeParam = searchParams.get("nfe");
  const openId = nfeParam && UUID_RE.test(nfeParam) ? nfeParam : null;

  function openDraft(id: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("aba", "nfe");
    if (id) params.set("nfe", id);
    else params.delete("nfe");
    router.replace(`${pathname}?${params}`, { scroll: false });
  }

  const upload = useMutation({
    mutationFn: async (xml: string) => unwrapResult(await callAction("nfe.upload", { xml })),
    onSuccess: async (draft) => {
      client.setQueryData(actionQuery("nfe.get", { id: draft.import.id }).queryKey, draft);
      await client.invalidateQueries({ queryKey: ["nfe", "nfe.list"] });
      openDraft(draft.import.id);
    },
  });

  if (openId) return <DraftLoader id={openId} onClose={() => openDraft(null)} />;

  return (
    <div className="space-y-6">
      <UploadArea pending={upload.isPending} error={upload.isError ? errorMessage(upload.error, "Não foi possível ler a NF-e.") : null} onXml={(xml) => upload.mutate(xml)} />
      <History onOpen={(row) => openDraft(row.id)} />
    </div>
  );
}

function DraftLoader({ id, onClose }: { id: string; onClose: () => void }) {
  const draft = useQuery(actionQuery("nfe.get", { id }));
  if (draft.isPending) {
    return (
      <div className="space-y-3" role="status" aria-busy="true" aria-label="Carregando NF-e">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
    );
  }
  if (draft.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 rounded-xl border border-expiry-expired-border bg-expiry-expired-bg/40 p-4 text-sm">
        <p>{errorMessage(draft.error, "Não foi possível abrir a NF-e.")}</p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void draft.refetch()}>
            <RotateCw className="size-3.5" aria-hidden="true" />
            Tentar novamente
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Voltar ao histórico
          </Button>
        </div>
      </div>
    );
  }
  return <NfeReview key={draft.data.import.id} draft={draft.data as NfeDraft} onClose={onClose} />;
}

function UploadArea({ pending, error, onXml }: { pending: boolean; error: string | null; onXml: (xml: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const [dragging, setDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  async function handle(file: File | undefined) {
    if (!file) return;
    setFileError(null);
    try {
      onXml(await readXmlFile(file));
    } catch (e) {
      setFileError(e instanceof Error ? e.message : "Não foi possível ler o arquivo.");
    }
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    void handle(event.dataTransfer.files[0]);
  };

  const message = fileError ?? error;
  return (
    <div className="space-y-2">
      <div
        data-slot="nfe-dropzone"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-8 text-center transition-colors",
          dragging ? "border-primary bg-primary/5" : "border-border bg-card",
        )}
      >
        {pending ? <Loader2 className="size-7 animate-spin text-primary" aria-hidden="true" /> : <FileUp className="size-7 text-primary" aria-hidden="true" />}
        <div>
          <p className="text-sm font-medium text-foreground">{pending ? "Lendo a NF-e…" : "Arraste o XML da NF-e aqui"}</p>
          <p className="text-xs text-muted-foreground">Modelo 55 · até 3 MB. Nada entra no estoque antes da conferência.</p>
        </div>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept=".xml,text/xml,application/xml"
          className="sr-only"
          onChange={(e) => {
            void handle(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Button variant="outline" className="h-10" disabled={pending} onClick={() => inputRef.current?.click()}>
          Escolher arquivo XML
        </Button>
      </div>
      {message && (
        <p role="alert" data-slot="nfe-upload-error" className="flex items-start gap-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {message}
        </p>
      )}
    </div>
  );
}

function History({ onOpen }: { onOpen: (row: NfeRow) => void }) {
  const [query, setQuery] = useState<PageQuery>({ page: 1, pageSize: 10, sort: [{ id: "created_at", desc: true }] });
  const list = useQuery({ ...actionQuery("nfe.list", query), placeholderData: keepPreviousData });
  return (
    <section aria-labelledby="nfe-history-title" className="space-y-3">
      <h2 id="nfe-history-title" className="text-sm font-semibold text-foreground">
        Histórico de importações
      </h2>
      <DataTable
        columns={columns}
        data={list.data ?? { rows: [], total: 0, page: 1, pageSize: 10 }}
        query={query}
        onQueryChange={setQuery}
        loading={list.isPending}
        error={list.isError ? errorMessage(list.error, "Não foi possível carregar o histórico.") : null}
        onRetry={() => void list.refetch()}
        searchPlaceholder="Buscar por número, chave ou CNPJ"
        emptyTitle="Nenhuma NF-e importada"
        emptyDescription="Importe o XML acima: os itens aparecem para conferência antes de entrar no estoque."
        getRowId={(r) => r.id}
        onRowClick={onOpen}
        rowActionLabel={(r) => (r.status === "draft" ? `Continuar conferência da NF-e ${r.number}` : `Ver NF-e ${r.number}`)}
      />
    </section>
  );
}
