"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { m } from "motion/react";
import { BarChart3, CalendarRange, ShoppingCart, TrendingDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { AbcTab } from "./abc-tab";
import { LossesTab } from "./losses-tab";
import { PeriodFilter, defaultPeriod, parsePeriod, type PeriodValue } from "./period-filter";
import { PurchaseTab } from "./purchase-tab";
import { TurnoverTab } from "./turnover-tab";

type Tab = "abc" | "turnover" | "losses" | "purchase";

const TABS: { id: Tab; label: string; icon: typeof BarChart3 }[] = [
  { id: "abc", label: "Curva ABC", icon: BarChart3 },
  { id: "turnover", label: "Giro e cobertura", icon: CalendarRange },
  { id: "losses", label: "Perdas", icon: TrendingDown },
  { id: "purchase", label: "Sugestão de compra", icon: ShoppingCart },
];

const TAB_IDS = TABS.map((tab) => tab.id);

function parseTab(value: string | null): Tab {
  return TAB_IDS.includes(value as Tab) ? (value as Tab) : "abc";
}

export function ReportsView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = parseTab(searchParams.get("aba"));
  const [period, setPeriod] = useState<PeriodValue>(defaultPeriod);
  const parsed = parsePeriod(period.from, period.to);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ abc: null, turnover: null, losses: null, purchase: null });

  const periodTab = tab !== "purchase";

  function select(next: Tab, focus = false) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "abc") params.delete("aba");
    else params.set("aba", next);
    router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
    if (focus) tabRefs.current[next]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const index = TAB_IDS.indexOf(tab);
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const next = TAB_IDS[(index + delta + TAB_IDS.length) % TAB_IDS.length] as Tab;
    select(next, true);
  }

  return (
    <section className="mx-auto max-w-7xl space-y-5" aria-labelledby="reports-title">
      <header className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
          <BarChart3 className="size-5" />
        </div>
        <div>
          <h1 id="reports-title" className="text-xl font-semibold tracking-tight text-foreground">
            Relatórios
          </h1>
          <p className="text-sm text-muted-foreground">
            Curva ABC, giro e cobertura, perdas e sugestão de compra com base no período escolhido.
          </p>
        </div>
      </header>

      <div role="tablist" aria-label="Relatórios" className="inline-flex flex-wrap rounded-lg border border-border bg-muted/50 p-1" onKeyDown={onKeyDown}>
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[id] = el;
              }}
              id={`reports-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`reports-panel-${id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => select(id)}
              className={cn(
                "relative flex min-h-9 items-center gap-2 rounded-md px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
                active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {active && (
                <m.span
                  layoutId="reports-tab-indicator"
                  className="absolute inset-0 rounded-md bg-card shadow-sm"
                  transition={{ type: "spring", stiffness: 500, damping: 40 }}
                  aria-hidden="true"
                />
              )}
              <Icon className="relative size-4" aria-hidden="true" />
              <span className="relative">{label}</span>
            </button>
          );
        })}
      </div>

      {periodTab && (
        <div className="rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm">
          <PeriodFilter value={period} onChange={setPeriod} />
        </div>
      )}

      <div id={`reports-panel-${tab}`} role="tabpanel" aria-labelledby={`reports-tab-${tab}`} className="space-y-4">
        {tab === "purchase" ? (
          <PurchaseTab />
        ) : parsed.ok ? (
          tab === "abc" ? (
            <AbcTab range={{ from: parsed.from, to: parsed.to }} />
          ) : tab === "turnover" ? (
            <TurnoverTab range={{ from: parsed.from, to: parsed.to }} />
          ) : (
            <LossesTab range={{ from: parsed.from, to: parsed.to }} />
          )
        ) : (
          <div className="rounded-xl border border-border bg-card p-10 text-center text-card-foreground shadow-sm" data-slot="reports-period-placeholder">
            <p className="text-sm font-medium text-foreground">Ajuste o período para carregar o relatório.</p>
            <p className="mt-1 text-sm text-muted-foreground">{parsed.message}</p>
          </div>
        )}
      </div>
    </section>
  );
}
