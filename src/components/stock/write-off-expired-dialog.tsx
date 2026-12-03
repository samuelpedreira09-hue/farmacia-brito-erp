"use client";

import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, RotateCw, ShieldAlert } from "lucide-react";
import { formatDate, formatQuantity, type LotRow, type WriteOffExpiredOutput } from "@/lib/contracts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { invalidateStockViews } from "@/lib/ui/queries";
import { useSingleFlight } from "@/lib/ui/use-single-flight";

export const DEFAULT_WRITE_OFF_REASON = "Baixa por vencimento";
export const PREVIEW_PAGE_SIZE = 200;
/** Teto da prévia (25 × 200 = 5.000 lotes). Acima disso a prévia avisa que é parcial. */
export const PREVIEW_MAX_PAGES = 25;

export interface WriteOffPreview {
  rows: LotRow[];
  /** total do servidor (count) — o que a action vai baixar */
  total: number;
  /** true quando rows não cobre o total (teto de páginas atingido) */
  partial: boolean;
}

/** Lê TODAS as páginas de lotes vencidos com saldo (mesmo escopo de stock.writeOffExpired sem lot_id). */
export async function loadWriteOffPreview(): Promise<WriteOffPreview> {
  const rows: LotRow[] = [];
  let total = 0;
  for (let page = 1; page <= PREVIEW_MAX_PAGES; page++) {
    const data = unwrapResult(
      await callAction("stock.listLots", {
        page,
        pageSize: PREVIEW_PAGE_SIZE,
        sort: [{ id: "expires_on", desc: false }],
        expiry_status: ["expired"],
        only_with_balance: true,
      }),
    );
    total = data.total;
    rows.push(...data.rows);
    if (rows.length >= total || data.rows.length === 0) break;
  }
  return { rows, total, partial: rows.length < total };
}

interface WriteOffExpiredDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Confirmação → stock.writeOffExpired → resultado (baixados + controlados pulados por exigir RT). */
export function WriteOffExpiredDialog({ open, onOpenChange }: WriteOffExpiredDialogProps) {
  const client = useQueryClient();
  const reasonId = useId();
  const [reason, setReason] = useState(DEFAULT_WRITE_OFF_REASON);
  const [result, setResult] = useState<WriteOffExpiredOutput | null>(null);
  // Snapshot dos vencidos antes da baixa: dá nome aos lotes pulados (skipped_rt_required = lot_ids).
  const [snapshot, setSnapshot] = useState<LotRow[]>([]);

  const expired = useQuery({
    queryKey: ["stock", "write-off-preview"],
    queryFn: loadWriteOffPreview,
    enabled: open && !result,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const { run: runOnce } = useSingleFlight();
  const mutation = useMutation({
    mutationFn: async (value: string) => unwrapResult(await callAction("stock.writeOffExpired", { reason: value })),
    onSuccess: async (data) => {
      setSnapshot(expired.data?.rows ?? []);
      setResult(data);
      await invalidateStockViews(client);
    },
  });

  function close(next: boolean) {
    if (next) return;
    onOpenChange(false);
    setResult(null);
    setReason(DEFAULT_WRITE_OFF_REASON);
    mutation.reset();
  }

  const trimmed = reason.trim();
  const reasonInvalid = trimmed.length < 3;

  if (result) {
    const lotById = new Map(snapshot.map((l) => [l.lot_id, l]));
    const lotsDone = new Set(result.movements.map((m) => m.lot_id)).size;
    const units = result.movements.reduce((s, m) => s + Math.abs(m.quantity), 0);
    return (
      <ConfirmDialog
        open={open}
        onOpenChange={close}
        title="Baixa de vencidos concluída"
        confirmLabel="Fechar"
        hideCancel
        onConfirm={() => close(false)}
      >
        <div data-slot="write-off-result" className="space-y-3 text-sm">
          <p className="flex items-start gap-2 text-foreground">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-expiry-ok" aria-hidden="true" />
            {lotsDone === 0
              ? "Nenhum lote foi baixado."
              : `${formatQuantity(lotsDone)} ${lotsDone === 1 ? "lote baixado" : "lotes baixados"} · ${formatQuantity(units)} un. retiradas do estoque.`}
          </p>
          {result.skipped_rt_required.length > 0 && (
            <div role="status" data-slot="write-off-skipped" className="rounded-lg border border-class-controlled/30 bg-class-controlled-bg/40 p-3">
              <p className="flex items-start gap-2 font-medium text-foreground">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {result.skipped_rt_required.length === 1
                  ? "1 lote de controlado/antimicrobiano não foi baixado: exige o farmacêutico RT."
                  : `${result.skipped_rt_required.length} lotes de controlados/antimicrobianos não foram baixados: exigem o farmacêutico RT.`}
              </p>
              <ul className="mt-2 space-y-1 pl-6 text-muted-foreground">
                {result.skipped_rt_required.map((id) => {
                  const lot = lotById.get(id);
                  return (
                    <li key={id}>
                      {lot ? `${lot.product_name} · lote ${lot.lot_number} · venceu em ${formatDate(lot.expires_on)}` : `Lote ${id}`}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </ConfirmDialog>
    );
  }

  const preview = expired.data;
  const rows = preview?.rows ?? [];
  const totalUnits = rows.reduce((s, r) => s + r.balance, 0);
  const restricted = rows.filter((r) => r.classification === "controlled" || r.classification === "antimicrobial").length;
  // Prévia confiável = carregada, sem erro e sem refetch em andamento. Falha bloqueia mesmo com cache.
  const previewReady = !!preview && !expired.isError && !expired.isFetching;

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={close}
      title="Baixar lotes vencidos?"
      description="Cada lote vencido com saldo recebe uma movimentação de vencimento com o motivo abaixo. O saldo não pode ser editado depois: corrija só por estorno."
      confirmLabel="Baixar vencidos"
      destructive
      pending={mutation.isPending}
      confirmDisabled={reasonInvalid || !previewReady || (preview?.total ?? 0) === 0}
      onConfirm={() => void runOnce(() => mutation.mutateAsync(trimmed))}
    >
      <div className="space-y-3 text-sm">
        {expired.isError ? (
          <div role="alert" data-slot="write-off-preview-error" className="flex flex-col items-start gap-2 text-destructive">
            <p>{errorMessage(expired.error, "Não foi possível contar os lotes vencidos.")} Sem a prévia não é possível confirmar.</p>
            <Button variant="outline" size="sm" onClick={() => void expired.refetch()} disabled={expired.isFetching}>
              <RotateCw className={expired.isFetching ? "size-3.5 animate-spin" : "size-3.5"} aria-hidden="true" />
              Tentar novamente
            </Button>
          </div>
        ) : !preview || expired.isFetching ? (
          <div className="h-5 w-48 animate-pulse rounded bg-muted" role="status" aria-label="Contando lotes vencidos" />
        ) : preview.total === 0 ? (
          <p data-slot="write-off-none" className="text-foreground">Nenhum lote vencido com saldo. Nada a baixar.</p>
        ) : (
          <p data-slot="write-off-summary" className="text-foreground">
            <strong>{formatQuantity(preview.total)}</strong> {preview.total === 1 ? "lote vencido" : "lotes vencidos"}
            {preview.partial ? (
              <span className="block text-xs text-expiry-critical" data-slot="write-off-partial">
                Prévia dos primeiros {formatQuantity(rows.length)} de {formatQuantity(preview.total)} lotes: {formatQuantity(totalUnits)} un. nesses lotes. A baixa inclui todos os {formatQuantity(preview.total)}.
              </span>
            ) : (
              <> · {formatQuantity(totalUnits)} un.</>
            )}
            {restricted > 0 && (
              <span className="block text-xs text-muted-foreground">
                {restricted} de controlado/antimicrobiano: só o farmacêutico RT baixa; para outros perfis eles são pulados.
              </span>
            )}
          </p>
        )}
        <div className="space-y-1.5">
          <label htmlFor={reasonId} className="font-medium text-foreground">
            Motivo
          </label>
          <input
            id={reasonId}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            aria-invalid={reasonInvalid || undefined}
            className="block h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive"
          />
          {reasonInvalid && <p className="text-xs text-destructive">Informe o motivo (mínimo 3 caracteres)</p>}
        </div>
        {mutation.isError && (
          <p role="alert" className="flex items-start gap-2 text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {errorMessage(mutation.error, "Não foi possível baixar os vencidos. Tente de novo.")}
          </p>
        )}
      </div>
    </ConfirmDialog>
  );
}
