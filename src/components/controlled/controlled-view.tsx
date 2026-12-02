"use client";

import { useRef, type KeyboardEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { m } from "motion/react";
import { ClipboardList, FilePlus2, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { DispensationQueue } from "./dispensation-queue";
import { NewDispensation } from "./new-dispensation";

type Tab = "nova" | "fila";
const TABS: { id: Tab; label: string; icon: typeof FilePlus2 }[] = [
  { id: "nova", label: "Nova dispensação", icon: FilePlus2 },
  { id: "fila", label: "Fila do RT", icon: ClipboardList },
];

export function ControlledView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab: Tab = searchParams.get("aba") === "fila" ? "fila" : "nova";
  const refs = useRef<Record<Tab, HTMLButtonElement | null>>({ nova: null, fila: null });

  function select(next: Tab, focus = false) {
    router.replace(next === "fila" ? `${pathname}?aba=fila` : pathname, { scroll: false });
    if (focus) refs.current[next]?.focus();
  }
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    select(tab === "nova" ? "fila" : "nova", true);
  }

  return (
    <section className="mx-auto max-w-6xl space-y-5" aria-labelledby="controlled-title">
      <header className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-lg bg-class-controlled-bg text-class-controlled" aria-hidden="true">
          <ShieldAlert className="size-5" />
        </div>
        <div>
          <h1 id="controlled-title" className="text-xl font-semibold tracking-tight text-foreground">
            Controlados
          </h1>
          <p className="text-sm text-muted-foreground">Dispensação com receita retida (Portaria 344/98, antimicrobianos e GLP-1). Só o RT finaliza.</p>
        </div>
      </header>

      <div role="tablist" aria-label="Controlados" className="inline-flex rounded-lg border border-border bg-muted/50 p-1" onKeyDown={onKeyDown}>
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              ref={(el) => {
                refs.current[id] = el;
              }}
              id={`controlled-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`controlled-panel-${id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => select(id)}
              className={cn(
                "relative flex min-h-9 items-center gap-2 rounded-md px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
                active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {active && (
                <m.span layoutId="controlled-tab-indicator" className="absolute inset-0 rounded-md bg-card shadow-sm" transition={{ type: "spring", stiffness: 500, damping: 40 }} aria-hidden="true" />
              )}
              <Icon className="relative size-4" aria-hidden="true" />
              <span className="relative">{label}</span>
            </button>
          );
        })}
      </div>

      <div id={`controlled-panel-${tab}`} role="tabpanel" aria-labelledby={`controlled-tab-${tab}`}>
        {tab === "nova" ? <NewDispensation /> : <DispensationQueue />}
      </div>
    </section>
  );
}
