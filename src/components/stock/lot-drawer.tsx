"use client";

import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, RotateCcw, RotateCw } from "lucide-react";
import { toast } from "sonner";
import {
  MOVEMENT_TYPE_LABEL,
  formatDateTime,
  formatQuantity,
  type LotRow,
  type MovementRow,
} from "@/lib/contracts";
import { BadgeClasse } from "@/components/badge-classe";
import { BadgeValidade } from "@/components/badge-validade";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Drawer } from "@/components/drawer";
import { Button } from "@/components/ui/button";
import { errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { actionQuery, invalidateStockViews } from "@/lib/ui/queries";
import { useSingleFlight } from "@/lib/ui/use-single-flight";
import { cn } from "@/lib/utils";

/** Identidade do lote aberto (sem saldo: o saldo vem sempre da consulta atual). */
export interface LotRef {
  lot_id: string;
  product_id: string;
  lot_number: string;
}

interface LotDrawerProps {
  lot: LotRef | null;
  onOpenChange: (open: boolean) => void;
}

export const STATEMENT_PAGE_SIZE = 100;
const LOOKUP_PAGE_SIZE = 200;

/**
 * Não há "get lot" no contrato: busca em stock.listLots (produto + número do lote, inclusive saldo 0)
 * e PAGINA até achar o lot_id ou esgotar o total — "q" é busca por trecho e pode trazer outros lotes.
 */
export async function findLotById(ref: LotRef): Promise<LotRow | null> {
  for (let page = 1; ; page++) {
    const data = unwrapResult(
      await callAction("stock.listLots", {
        product_id: ref.product_id,
        q: ref.lot_number,
        only_with_balance: false,
        page,
        pageSize: LOOKUP_PAGE_SIZE,
        sort: [{ id: "lot_id", desc: false }],
      }),
    );
    const found = data.rows.find((row) => row.lot_id === ref.lot_id);
    if (found) return found;
    if (data.rows.length === 0 || page * LOOKUP_PAGE_SIZE >= data.total) return null;
  }
}

/** Pode estornar: não é estorno e ainda não foi estornado (o banco revalida). */
export function canReverse(mv: MovementRow, all: MovementRow[]): boolean {
  if (mv.reverses_movement_id !== null) return false;
  return !all.some((other) => other.reverses_movement_id === mv.id);
}

export function LotDrawer({ lot: ref, onOpenChange }: LotDrawerProps) {
  const open = ref !== null;
  // Detalhe atual do lote (inclusive saldo 0). Chave no grupo "stock": refaz após o estorno.
  const detail = useQuery({
    queryKey: ["stock", "lot-detail", ref?.lot_id ?? null],
    queryFn: () => findLotById(ref!),
    enabled: open,
  });
  const movements = useQuery({
    ...actionQuery("stock.listMovements", {
      lot_id: ref?.lot_id,
      page: 1,
      pageSize: STATEMENT_PAGE_SIZE,
      sort: [{ id: "occurred_at", desc: true }],
    }),
    enabled: open,
  });
  const [reversing, setReversing] = useState<MovementRow | null>(null);
  const rows = movements.data?.rows ?? [];
  const totalMovements = movements.data?.total ?? 0;
  const lot: LotRow | null | undefined = detail.data;

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={ref ? `Lote ${ref.lot_number}` : "Lote"}
      description={lot?.product_name}
      size="lg"
    >
      {ref && (
        <div className="space-y-5">
          {detail.isPending ? (
            <div className="grid grid-cols-2 gap-3" aria-busy="true" aria-label="Carregando lote">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : detail.isError || !lot ? (
            <div role="alert" className="flex flex-col items-start gap-2 rounded-lg border border-expiry-expired-border bg-expiry-expired-bg/40 p-3 text-sm">
              <p>{detail.isError ? errorMessage(detail.error, "Não foi possível carregar o lote.") : "Lote não encontrado."}</p>
              <Button variant="outline" size="sm" onClick={() => void detail.refetch()}>
                <RotateCw className="size-3.5" aria-hidden="true" />
                Tentar novamente
              </Button>
            </div>
          ) : (
          <>
          <dl className="grid grid-cols-2 gap-3 text-sm" data-slot="lot-detail">
            <div>
              <dt className="text-xs text-muted-foreground">Validade</dt>
              <dd className="mt-1">
                <BadgeValidade expiresOn={lot.expires_on} showDate />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Saldo</dt>
              <dd className="mt-1 text-lg font-semibold tabular" data-slot="lot-balance">
                {formatQuantity(lot.balance)} un.
                {detail.isFetching && <span className="ml-2 text-xs font-normal text-muted-foreground">atualizando…</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Classificação</dt>
              <dd className="mt-1">
                <BadgeClasse classification={lot.classification} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Local</dt>
              <dd className="mt-1">{lot.location ?? "—"}</dd>
            </div>
          </dl>
          {lot.balance === 0 && (
            <p role="status" data-slot="lot-zeroed" className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-foreground">
              Lote sem saldo: ele sai da lista de lotes com saldo, mas o extrato continua disponível.
            </p>
          )}
          </>
          )}

          <section aria-labelledby="lot-statement-title">
            <h3 id="lot-statement-title" className="text-sm font-semibold text-foreground">
              Extrato de movimentações
            </h3>
            <p className="text-xs text-muted-foreground">
              Saldo = soma das movimentações. Correção só por estorno.
              {totalMovements > STATEMENT_PAGE_SIZE && (
                <span data-slot="statement-truncated">
                  {" "}
                  Mostrando os {STATEMENT_PAGE_SIZE} movimentos mais recentes de {formatQuantity(totalMovements)}.
                </span>
              )}
            </p>

            <div className="mt-3">
              {movements.isPending ? (
                <div className="space-y-2" aria-busy="true" aria-label="Carregando extrato">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
                  ))}
                </div>
              ) : movements.isError ? (
                <div role="alert" className="flex flex-col items-start gap-2 rounded-lg border border-expiry-expired-border bg-expiry-expired-bg/40 p-3 text-sm">
                  <p>{errorMessage(movements.error, "Não foi possível carregar o extrato.")}</p>
                  <Button variant="outline" size="sm" onClick={() => void movements.refetch()}>
                    <RotateCw className="size-3.5" aria-hidden="true" />
                    Tentar novamente
                  </Button>
                </div>
              ) : rows.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">Nenhuma movimentação neste lote.</p>
              ) : (
                <ul className="divide-y divide-border rounded-lg border border-border" data-slot="lot-statement">
                  {rows.map((mv) => (
                    <li key={mv.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-foreground">
                          {MOVEMENT_TYPE_LABEL[mv.type]}
                          {mv.reverses_movement_id !== null && (
                            <span className="ml-1.5 text-xs font-normal text-muted-foreground">(estorno do #{mv.reverses_movement_id})</span>
                          )}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {formatDateTime(mv.occurred_at)} · {mv.user_name} · {mv.reason}
                        </p>
                      </div>
                      <span className={cn("font-semibold tabular", mv.quantity < 0 ? "text-expiry-expired" : "text-expiry-ok")}>
                        {mv.quantity > 0 ? "+" : ""}
                        {formatQuantity(mv.quantity)}
                      </span>
                      {canReverse(mv, rows) ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="pointer-coarse:min-h-11"
                          onClick={() => setReversing(mv)}
                          aria-label={`Estornar ${MOVEMENT_TYPE_LABEL[mv.type].toLowerCase()} de ${formatQuantity(mv.quantity)} em ${formatDateTime(mv.occurred_at)}`}
                        >
                          <RotateCcw className="size-3.5" aria-hidden="true" />
                          Estornar
                        </Button>
                      ) : (
                        <span className="w-[76px] text-right text-xs text-muted-foreground">
                          {mv.reverses_movement_id === null ? "Estornado" : ""}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}
      <ReverseMovementDialog movement={reversing} onClose={() => setReversing(null)} />
    </Drawer>
  );
}

function ReverseMovementDialog({ movement, onClose }: { movement: MovementRow | null; onClose: () => void }) {
  const client = useQueryClient();
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const { run: runOnce } = useSingleFlight();
  const mutation = useMutation({
    mutationFn: async (input: { movement_id: number; reason: string }) =>
      unwrapResult(await callAction("stock.reverseMovement", input)),
    onSuccess: async () => {
      toast.success("Estorno registrado.");
      await invalidateStockViews(client);
      close();
    },
  });

  function close() {
    setReason("");
    setTouched(false);
    mutation.reset();
    onClose();
  }

  const trimmed = reason.trim();
  const invalid = trimmed.length < 3;

  return (
    <ConfirmDialog
      open={movement !== null}
      onOpenChange={(next) => !next && close()}
      title="Estornar movimentação?"
      description={
        movement
          ? `${MOVEMENT_TYPE_LABEL[movement.type]} de ${formatQuantity(movement.quantity)} un. em ${formatDateTime(movement.occurred_at)}. O estorno cria uma movimentação oposta; a original não é alterada.`
          : undefined
      }
      confirmLabel="Estornar"
      destructive
      pending={mutation.isPending}
      onConfirm={() => {
        setTouched(true);
        if (!invalid && movement) void runOnce(() => mutation.mutateAsync({ movement_id: movement.id, reason: trimmed }));
      }}
    >
      <div className="space-y-1.5 text-sm">
        <label htmlFor={reasonId} className="font-medium text-foreground">
          Motivo do estorno
        </label>
        <textarea
          id={reasonId}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onBlur={() => setTouched(true)}
          rows={3}
          maxLength={500}
          aria-invalid={(touched && invalid) || undefined}
          placeholder="Ex.: lançamento duplicado"
          className="block w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive"
        />
        {touched && invalid && <p className="text-xs text-destructive">Informe o motivo (mínimo 3 caracteres)</p>}
        {mutation.isError && (
          <p role="alert" className="flex items-start gap-2 text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {errorMessage(mutation.error, "Não foi possível estornar. Tente de novo.")}
          </p>
        )}
      </div>
    </ConfirmDialog>
  );
}
