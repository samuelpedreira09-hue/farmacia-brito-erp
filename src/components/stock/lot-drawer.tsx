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
import { cn } from "@/lib/utils";

interface LotDrawerProps {
  lot: LotRow | null;
  onOpenChange: (open: boolean) => void;
}

/** Pode estornar: não é estorno e ainda não foi estornado (o banco revalida). */
export function canReverse(mv: MovementRow, all: MovementRow[]): boolean {
  if (mv.reverses_movement_id !== null) return false;
  return !all.some((other) => other.reverses_movement_id === mv.id);
}

export function LotDrawer({ lot, onOpenChange }: LotDrawerProps) {
  const open = lot !== null;
  const movements = useQuery({
    ...actionQuery("stock.listMovements", {
      lot_id: lot?.lot_id,
      page: 1,
      pageSize: 100,
      sort: [{ id: "occurred_at", desc: true }],
    }),
    enabled: open,
  });
  const [reversing, setReversing] = useState<MovementRow | null>(null);
  const rows = movements.data?.rows ?? [];

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={lot ? `Lote ${lot.lot_number}` : "Lote"}
      description={lot?.product_name}
      size="lg"
    >
      {lot && (
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Validade</dt>
              <dd className="mt-1">
                <BadgeValidade expiresOn={lot.expires_on} showDate />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Saldo</dt>
              <dd className="mt-1 text-lg font-semibold tabular">{formatQuantity(lot.balance)} un.</dd>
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

          <section aria-labelledby="lot-statement-title">
            <h3 id="lot-statement-title" className="text-sm font-semibold text-foreground">
              Extrato de movimentações
            </h3>
            <p className="text-xs text-muted-foreground">Saldo = soma das movimentações. Correção só por estorno.</p>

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
        if (!invalid && movement) mutation.mutate({ movement_id: movement.id, reason: trimmed });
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
