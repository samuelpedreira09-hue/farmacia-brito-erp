"use client";

import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { animate, m, useMotionValue, useReducedMotion } from "motion/react";
import { formatBRL, formatQuantity } from "@/lib/contracts";
import { cn } from "@/lib/utils";

export type KpiTone = "default" | "success" | "warning" | "danger";

const TONE_ACCENT: Record<KpiTone, string> = {
  default: "bg-primary/10 text-primary",
  success: "bg-expiry-ok-bg text-expiry-ok",
  warning: "bg-expiry-critical-bg text-expiry-critical",
  danger: "bg-expiry-expired-bg text-expiry-expired",
};

export interface KpiCardProps {
  title: string;
  value: number;
  format?: "currency" | "integer";
  formatter?: (value: number) => string;
  subtitle?: string;
  icon?: LucideIcon;
  tone?: KpiTone;
  index?: number;
  loading?: boolean;
  className?: string;
}

export function KpiCard({
  title,
  value,
  format = "integer",
  formatter,
  subtitle,
  icon: Icon,
  tone = "default",
  index = 0,
  loading = false,
  className,
}: KpiCardProps) {
  const shouldReduceMotion = useReducedMotion();
  const motionValue = useMotionValue(shouldReduceMotion ? value : 0);
  const [displayValue, setDisplayValue] = useState<number>(value);
  const hasAnimatedOnce = useRef(false);

  useEffect(() => {
    if (shouldReduceMotion) {
      return;
    }

    const controls = animate(motionValue, value, {
      duration: hasAnimatedOnce.current ? 0.25 : 0.45,
      ease: [0.2, 0.8, 0.2, 1],
      onUpdate: (latest) => {
        setDisplayValue(format === "integer" ? Math.round(latest) : latest);
      },
    });
    hasAnimatedOnce.current = true;
    return () => controls.stop();
  }, [value, format, motionValue, shouldReduceMotion]);

  const effectiveValue = shouldReduceMotion ? value : displayValue;

  const formatted = formatter
    ? formatter(effectiveValue)
    : format === "currency"
      ? formatBRL(effectiveValue)
      : formatQuantity(Math.round(effectiveValue));

  return (
    <m.div
      data-slot="kpi-card"
      initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.2,
        delay: shouldReduceMotion ? 0 : Math.min(index * 0.04, 0.24),
        ease: [0.2, 0.8, 0.2, 1],
      }}
      className={cn(
        "@container min-w-0 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {title}
        </p>
        {Icon && (
          <div
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-lg",
              TONE_ACCENT[tone],
            )}
            aria-hidden="true"
          >
            <Icon className="size-4" />
          </div>
        )}
      </div>

      {loading ? (
        <div className="mt-3 space-y-2" role="status" aria-busy="true" aria-label="Carregando indicador">
          <div className="h-8 w-28 animate-pulse rounded-md bg-muted" />
          <div className="h-3.5 w-36 animate-pulse rounded-md bg-muted" />
        </div>
      ) : (
        <>
          <p
            data-numeric
            className="mt-2 text-[length:min(var(--font-size-kpi),11cqi)] font-semibold leading-tight whitespace-nowrap tracking-tight text-foreground tabular"
          >
            {formatted}
          </p>
          {subtitle && (
            <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
          )}
        </>
      )}
    </m.div>
  );
}
