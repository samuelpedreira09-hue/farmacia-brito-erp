"use client";

import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { LOSS_REASON_LABEL, formatQuantity, registerLotMovementInput, type LotRow } from "@/lib/contracts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { parseIntegerBR } from "@/lib/ui/parse-number";
import { requiresLossReason } from "@/lib/ui/prescription-rules";
import { invalidateStockViews } from "@/lib/ui/queries";
import { useSingleFlight } from "@/lib/ui/use-single-flight";

const LOSS_CODES = Object.keys(LOSS_REASON_LABEL).map(Number);
const inputClass =
  "block h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive";

/**
 * Perda/avaria de um lote → stock.registerLotMovement(type "loss", quantidade negativa).
 * Controlado/antimicrobiano exige o motivo oficial do SNGPC (LOSS_REASON_LABEL) e o farmacêutico RT (o banco confere).
 */
export function LossDialog({ lot, open, onOpenChange }: { lot: LotRow; open: boolean; onOpenChange: (open: boolean) => void }) {
  const client = useQueryClient();
  const ids = { qty: useId(), code: useId(), reason: useId() };
  const [qty, setQty] = useState("");
  const [code, setCode] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Partial<Record<"qty" | "code" | "reason", string>>>({});
  const { run } = useSingleFlight();
  const mustCode = requiresLossReason(lot.classification);

  const mutation = useMutation({
    mutationFn: async (input: unknown) => unwrapResult(await callAction("stock.registerLotMovement", input)),
  });

  function close() {
    setQty("");
    setCode("");
    setReason("");
    setErrors({});
    mutation.reset();
    onOpenChange(false);
  }

  function submit() {
    const next: typeof errors = {};
    const parsedQty = parseIntegerBR(qty);
    if (!parsedQty.ok || !parsedQty.value) next.qty = "Informe a quantidade perdida (inteiro maior que zero)";
    else if (parsedQty.value > lot.balance) next.qty = `Máximo: saldo do lote (${formatQuantity(lot.balance)} un.)`;
    if (mustCode && !code) next.code = "Controlado/antimicrobiano exige o motivo oficial (SNGPC)";
    if (reason.trim().length < 3) next.reason = "Informe o motivo (mínimo 3 caracteres)";
    setErrors(next);
    if (Object.keys(next).length || !parsedQty.ok || !parsedQty.value) return;
    const input = registerLotMovementInput.safeParse({
      lot_id: lot.lot_id,
      type: "loss",
      quantity: -parsedQty.value,
      reason: reason.trim(),
      loss_reason_code: code ? Number(code) : undefined,
    });
    if (!input.success) {
      setErrors({ reason: input.error.issues[0]?.message ?? "Dados inválidos" });
      return;
    }
    void run(async () => {
      await mutation.mutateAsync(input.data);
      toast.success(`Perda registrada: −${formatQuantity(parsedQty.value!)} un. no lote ${lot.lot_number}.`);
      await invalidateStockViews(client);
      close();
    });
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && close()}
      title={`Registrar perda — lote ${lot.lot_number}`}
      description={`Saldo atual: ${formatQuantity(lot.balance)} un. A perda é uma movimentação negativa; corrija só por estorno.`}
      confirmLabel="Registrar perda"
      destructive
      pending={mutation.isPending}
      onConfirm={submit}
    >
      <div className="space-y-3 text-sm" data-slot="loss-form">
        <div className="space-y-1.5">
          <label htmlFor={ids.qty} className="font-medium text-foreground">
            Quantidade perdida
          </label>
          <input id={ids.qty} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} aria-invalid={errors.qty ? true : undefined} className={inputClass} />
          {errors.qty && <p className="text-xs text-destructive">{errors.qty}</p>}
        </div>
        <div className="space-y-1.5">
          <label htmlFor={ids.code} className="font-medium text-foreground">
            Motivo oficial (SNGPC){mustCode ? " *" : ""}
          </label>
          <select id={ids.code} value={code} onChange={(e) => setCode(e.target.value)} aria-invalid={errors.code ? true : undefined} className={inputClass}>
            <option value="">{mustCode ? "Selecione" : "Opcional"}</option>
            {LOSS_CODES.map((c) => (
              <option key={c} value={c}>
                {LOSS_REASON_LABEL[c]}
              </option>
            ))}
          </select>
          {errors.code ? (
            <p className="text-xs text-destructive">{errors.code}</p>
          ) : (
            mustCode && <p className="text-xs text-muted-foreground">Obrigatório para controlado/antimicrobiano. Só o farmacêutico RT registra.</p>
          )}
        </div>
        <div className="space-y-1.5">
          <label htmlFor={ids.reason} className="font-medium text-foreground">
            Descrição
          </label>
          <input id={ids.reason} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: embalagem violada" aria-invalid={errors.reason ? true : undefined} className={inputClass} />
          {errors.reason && <p className="text-xs text-destructive">{errors.reason}</p>}
        </div>
        {mutation.isError && (
          <p role="alert" className="flex items-start gap-2 text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {errorMessage(mutation.error, "Não foi possível registrar a perda.")}
          </p>
        )}
      </div>
    </ConfirmDialog>
  );
}
