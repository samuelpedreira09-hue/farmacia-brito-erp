"use client";

import { ArrowRight, Clock } from "lucide-react";
import { formatDateTime, type AuditRow } from "@/lib/contracts";
import { Drawer } from "@/components/drawer";
import { cn } from "@/lib/utils";
import {
  AUDIT_ACTION_LABEL,
  AUDIT_ACTION_STYLE,
  AUDIT_TABLE_LABEL,
  auditFieldLabel,
  auditFields,
  formatAuditValue,
} from "./audit-labels";

export interface AuditDrawerProps {
  row: AuditRow | null;
  onClose: () => void;
}

export function AuditDrawer({ row, onClose }: AuditDrawerProps) {
  const tableLabel = row ? (AUDIT_TABLE_LABEL[row.table_name] ?? row.table_name) : "";

  return (
    <Drawer
      open={row !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={row ? `${AUDIT_ACTION_LABEL[row.action]} em ${tableLabel}` : "Detalhe da auditoria"}
      description={row ? `Registro ${row.record_id} · ${formatDateTime(row.changed_at)}` : undefined}
      size="lg"
    >
      {row && <AuditDetail row={row} />}
    </Drawer>
  );
}

function AuditDetail({ row }: { row: AuditRow }) {
  const fields = auditFields(row);
  const changed = new Set(row.changed_fields);
  const isUpdate = row.action === "UPDATE";
  const showBefore = row.action !== "INSERT";
  const showAfter = row.action !== "DELETE";

  return (
    <div className="space-y-5" data-slot="audit-detail">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold", AUDIT_ACTION_STYLE[row.action])}>
          {AUDIT_ACTION_LABEL[row.action]}
        </span>
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock className="size-3.5" aria-hidden="true" />
          <span className="tabular">{formatDateTime(row.changed_at)}</span>
        </span>
        <span className="text-xs text-muted-foreground">
          por <span className="font-medium text-foreground">{row.changed_by_name}</span>
        </span>
      </div>

      <dl className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">Tabela</dt>
          <dd className="text-foreground">{AUDIT_TABLE_LABEL[row.table_name] ?? row.table_name}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Registro</dt>
          <dd className="truncate font-mono text-xs text-foreground" title={row.record_id}>
            {row.record_id}
          </dd>
        </div>
      </dl>

      {fields.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sem dados registrados para esta alteração.</p>
      ) : isUpdate ? (
        <div className="overflow-hidden rounded-lg border border-border" data-slot="audit-diff">
          <div className="grid grid-cols-[minmax(7rem,1fr)_1fr_auto_1fr] items-center gap-2 border-b border-border bg-muted/40 px-3 py-2 text-xs font-semibold text-muted-foreground">
            <span>Campo</span>
            <span>Antes</span>
            <span aria-hidden="true" />
            <span>Depois</span>
          </div>
          <ul className="divide-y divide-border">
            {fields.map((field) => {
              const isChanged = changed.has(field);
              const before = formatAuditValue(field, row.old_data?.[field]);
              const after = formatAuditValue(field, row.new_data?.[field]);
              return (
                <li
                  key={field}
                  data-slot="audit-field"
                  data-field={field}
                  data-changed={isChanged ? "true" : "false"}
                  className={cn(
                    "grid grid-cols-[minmax(7rem,1fr)_1fr_auto_1fr] items-start gap-2 px-3 py-2 text-sm",
                    isChanged && "border-l-2 border-l-expiry-warning bg-expiry-warning-bg/40",
                  )}
                >
                  <span className="font-medium text-foreground">
                    {auditFieldLabel(field)}
                    {isChanged && <span className="sr-only"> (campo alterado)</span>}
                  </span>
                  <span className={cn("break-words", isChanged ? "text-muted-foreground line-through decoration-muted-foreground/50" : "text-muted-foreground")}>
                    {before}
                  </span>
                  <ArrowRight className={cn("mt-0.5 size-3.5", isChanged ? "text-expiry-warning" : "text-muted-foreground/40")} aria-hidden="true" />
                  <span className={cn("break-words", isChanged ? "font-semibold text-foreground" : "text-muted-foreground")}>{after}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <section aria-label={showBefore ? "Dados antes da exclusão" : "Dados incluídos"} className="rounded-lg border border-border">
          <ul className="divide-y divide-border">
            {fields.map((field) => {
              const value = showBefore ? row.old_data?.[field] : row.new_data?.[field];
              return (
                <li key={field} data-slot="audit-field" data-field={field} className="grid grid-cols-[minmax(7rem,1fr)_2fr] gap-2 px-3 py-2 text-sm">
                  <span className="font-medium text-foreground">{auditFieldLabel(field)}</span>
                  <span className="break-words text-muted-foreground">{formatAuditValue(field, value)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {showAfter && row.action === "INSERT" && (
        <p className="text-xs text-muted-foreground">Inclusão registrada na trilha imutável de auditoria.</p>
      )}
    </div>
  );
}
