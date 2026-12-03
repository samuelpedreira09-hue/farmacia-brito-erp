import { AlertOctagon, AlertTriangle, CheckCircle2, Clock, type LucideIcon } from "lucide-react";
import {
  EXPIRY_STATUS_LABEL,
  expiryLabel,
  formatDate,
  getExpiryStatus,
  type ExpiryStatus,
  type ExpiryThresholds,
} from "@/lib/contracts";
import { cn } from "@/lib/utils";

const STATUS_STYLE: Record<
  ExpiryStatus,
  {
    className: string;
    icon: LucideIcon;
  }
> = {
  expired: {
    className: "bg-expiry-expired-bg text-expiry-expired border-expiry-expired-border",
    icon: AlertOctagon,
  },
  critical: {
    className: "bg-expiry-critical-bg text-expiry-critical border-expiry-critical-border",
    icon: AlertTriangle,
  },
  warning: {
    className: "bg-expiry-warning-bg text-expiry-warning border-expiry-warning-border",
    icon: Clock,
  },
  ok: {
    className: "bg-expiry-ok-bg text-expiry-ok border-expiry-ok-border",
    icon: CheckCircle2,
  },
};

export interface BadgeValidadeProps {
  expiresOn: string;
  today?: string;
  thresholds?: ExpiryThresholds;
  showDate?: boolean;
  className?: string;
}

export function BadgeValidade({
  expiresOn,
  today,
  thresholds,
  showDate = false,
  className,
}: BadgeValidadeProps) {
  const status = getExpiryStatus(expiresOn, today, thresholds);
  const label = expiryLabel(expiresOn, today);
  const { className: statusClass, icon: Icon } = STATUS_STYLE[status];

  return (
    <span
      data-slot="badge-validade"
      data-status={status}
      title={`${EXPIRY_STATUS_LABEL[status]} — Validade: ${formatDate(expiresOn)}`}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap tabular",
        statusClass,
        className,
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
      {showDate && (
        <span className="font-normal">· {formatDate(expiresOn)}</span>
      )}
    </span>
  );
}
