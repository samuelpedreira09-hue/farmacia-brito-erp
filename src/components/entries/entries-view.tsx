"use client";

import { useRef, type KeyboardEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { m } from "motion/react";
import { FileCode2, PackagePlus, ScanBarcode } from "lucide-react";
import { cn } from "@/lib/utils";
import { ManualEntry } from "./manual-entry";
import { NfeImport } from "./nfe-import";

type Tab = "manual" | "nfe";
const TABS: { id: Tab; label: string; icon: typeof ScanBarcode }[] = [
  { id: "manual", label: "Manual", icon: ScanBarcode },
  { id: "nfe", label: "NF-e (XML)", icon: FileCode2 },
];

/** ?aba=nfe abre a NF-e; qualquer outra coisa (inclusive F4, que navega sem query) abre a Manual. */
export function EntriesView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab: Tab = searchParams.get("aba") === "nfe" ? "nfe" : "manual";
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ manual: null, nfe: null });

  function select(next: Tab, focus = false) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "nfe") params.set("aba", "nfe");
    else params.delete("aba");
    params.delete("nfe");
    router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
    if (focus) tabRefs.current[next]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    select(tab === "manual" ? "nfe" : "manual", true);
  }

  return (
    <section className="mx-auto max-w-7xl space-y-5" aria-labelledby="entries-title">
      <header className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
          <PackagePlus className="size-5" />
        </div>
        <div>
          <h1 id="entries-title" className="text-xl font-semibold tracking-tight text-foreground">
            Entradas
          </h1>
          <p className="text-sm text-muted-foreground">Recebimento por leitura do código de barras ou pela NF-e (XML) com conferência.</p>
        </div>
      </header>

      <div role="tablist" aria-label="Tipo de entrada" className="inline-flex rounded-lg border border-border bg-muted/50 p-1" onKeyDown={onKeyDown}>
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[id] = el;
              }}
              id={`entries-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`entries-panel-${id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => select(id)}
              className={cn(
                "relative flex min-h-9 items-center gap-2 rounded-md px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
                active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {active && (
                <m.span
                  layoutId="entries-tab-indicator"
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

      <div id={`entries-panel-${tab}`} role="tabpanel" aria-labelledby={`entries-tab-${tab}`}>
        {tab === "manual" ? <ManualEntry /> : <NfeImport />}
      </div>
    </section>
  );
}
