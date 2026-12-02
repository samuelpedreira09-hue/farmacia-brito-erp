"use client";

import { useId } from "react";
import { formatDate, parseDateBR, todayInAppTz } from "@/lib/contracts";
import { maskDateBR } from "@/lib/ui/date-input";
import { addDaysIsoUtc } from "@/lib/ui/date-math";
import { cn } from "@/lib/utils";

export interface PeriodValue {
  /** dd/mm/aaaa, como aparece nos campos. */
  from: string;
  to: string;
}

export type ParsedPeriod =
  | { ok: true; from: string; to: string }
  | { ok: false; message: string };

export const PERIOD_ORDER_MESSAGE = "A data final deve ser igual ou posterior à inicial";
export const PERIOD_INVALID_DATE_MESSAGE = "Data inválida. Use dd/mm/aaaa";

/** Últimos 30 dias (hoje incluído), no fuso da farmácia. */
export function defaultPeriod(today: string = todayInAppTz()): PeriodValue {
  return { from: formatDate(addDaysIsoUtc(today, -29)), to: formatDate(today) };
}

/** Valida os dois campos dd/mm/aaaa e devolve as datas ISO do contrato (yyyy-MM-dd). */
export function parsePeriod(fromRaw: string, toRaw: string): ParsedPeriod {
  const from = parseDateBR(fromRaw);
  if (!from) return { ok: false, message: `Data inicial — ${PERIOD_INVALID_DATE_MESSAGE}` };
  const to = parseDateBR(toRaw);
  if (!to) return { ok: false, message: `Data final — ${PERIOD_INVALID_DATE_MESSAGE}` };
  if (from > to) return { ok: false, message: PERIOD_ORDER_MESSAGE };
  return { ok: true, from, to };
}

export interface PeriodFilterProps {
  value: PeriodValue;
  onChange: (next: PeriodValue) => void;
  /** Desabilita os campos durante um carregamento que não deve aceitar troca de período. */
  disabled?: boolean;
}

export function PeriodFilter({ value, onChange, disabled = false }: PeriodFilterProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const parsed = parsePeriod(value.from, value.to);
  const complete = value.from.length === 10 && value.to.length === 10;
  const showError = complete && !parsed.ok;

  return (
    <div className="flex flex-col gap-2" data-slot="period-filter">
      <div role="group" aria-label="Período do relatório" className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-from`} className="text-xs font-medium text-muted-foreground">
            De
          </label>
          <input
            id={`${id}-from`}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={10}
            placeholder="dd/mm/aaaa"
            value={value.from}
            disabled={disabled}
            aria-invalid={showError || undefined}
            aria-describedby={showError ? errorId : undefined}
            onChange={(event) => onChange({ ...value, from: maskDateBR(event.target.value) })}
            className={cn(
              "h-9 w-32 rounded-lg border border-input bg-background px-2.5 text-sm text-foreground tabular placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40 disabled:opacity-60",
              showError && "border-destructive",
            )}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-to`} className="text-xs font-medium text-muted-foreground">
            Até
          </label>
          <input
            id={`${id}-to`}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={10}
            placeholder="dd/mm/aaaa"
            value={value.to}
            disabled={disabled}
            aria-invalid={showError || undefined}
            aria-describedby={showError ? errorId : undefined}
            onChange={(event) => onChange({ ...value, to: maskDateBR(event.target.value) })}
            className={cn(
              "h-9 w-32 rounded-lg border border-input bg-background px-2.5 text-sm text-foreground tabular placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40 disabled:opacity-60",
              showError && "border-destructive",
            )}
          />
        </div>
        <p className="pb-2 text-xs text-muted-foreground">Padrão: últimos 30 dias.</p>
      </div>
      {showError && (
        <p id={errorId} role="alert" className="text-sm font-medium text-destructive">
          {parsed.message}
        </p>
      )}
    </div>
  );
}
