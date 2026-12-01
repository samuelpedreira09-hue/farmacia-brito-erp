"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Command } from "cmdk";
import { AnimatePresence, m } from "motion/react";
import { ArrowRight, Layers, Moon, Pill, Search, Sun } from "lucide-react";
import { toast } from "sonner";
import { BadgeClasse } from "@/components/badge-classe";
import { useTheme } from "@/components/providers";
import { formatBRL, formatQuantity } from "@/lib/contracts";
import { mockSearchProducts } from "@/lib/ui/mocks/products";
import { ALL_NAV_ITEMS } from "@/lib/ui/navigation";
import { useModalFocus } from "@/lib/ui/use-modal-focus";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setQuery("");
    }
    onOpenChange(next);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        handleOpenChange(!open);
        return;
      }
      if (event.key === "F2") {
        event.preventDefault();
        handleOpenChange(true);
        return;
      }
      if (event.key === "F4") {
        event.preventDefault();
        handleOpenChange(false);
        router.push("/estoque/entradas");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Diálogo modal: foco inicial no campo, Tab/Shift+Tab contidos, Esc fecha e devolve o foco.
  useModalFocus({
    open,
    containerRef: dialogRef,
    initialFocusRef: inputRef,
    onClose: () => handleOpenChange(false),
  });

  const { data: productHits = [], isFetching } = useQuery({
    queryKey: ["command-palette-products", query],
    queryFn: async () => {
      const res = await mockSearchProducts(query, 8);
      if (!res.ok) return [];
      return res.data;
    },
    enabled: open,
  });

  const navigateTo = (href: string) => {
    handleOpenChange(false);
    router.push(href);
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          ref={dialogRef}
          tabIndex={-1}
          className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh] outline-none"
          role="dialog"
          aria-modal="true"
          aria-label="Paleta de comandos e busca global"
        >
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => handleOpenChange(false)}
            className="fixed inset-0 bg-foreground/35 backdrop-blur-[2px]"
            aria-hidden="true"
          />

          <m.div
            initial={{ opacity: 0, scale: 0.98, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -8 }}
            transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
            className="relative z-10 w-full max-w-2xl overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg"
          >
            <Command shouldFilter={false} className="flex flex-col">
              <div className="flex items-center gap-2.5 border-b border-border px-3.5">
                <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <Command.Input
                  ref={inputRef}
                  value={query}
                  onValueChange={setQuery}
                  placeholder="Buscar produto por nome, princípio ativo ou EAN, ou pular para tela..."
                  className="h-12 w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
                <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                  ESC
                </kbd>
              </div>

              <Command.List className="max-h-[60vh] overflow-y-auto p-2">
                <Command.Empty className="py-8 text-center text-sm text-muted-foreground">
                  {isFetching ? "Buscando..." : "Nenhum resultado encontrado."}
                </Command.Empty>

                {productHits.length > 0 && (
                  <Command.Group
                    heading="Produtos (mock)"
                    className="px-1 py-1.5 text-xs font-semibold text-muted-foreground"
                  >
                    {productHits.map((hit) => (
                      <Command.Item
                        key={hit.id}
                        value={`product-${hit.id}-${hit.name}-${hit.ean ?? ""}`}
                        onSelect={() => {
                          toast.info(`Produto selecionado: ${hit.name}`);
                          navigateTo(`/estoque/produtos?q=${encodeURIComponent(hit.ean ?? hit.name)}`);
                        }}
                        className="mt-1 flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-sm text-foreground aria-selected:bg-accent aria-selected:text-accent-foreground"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Pill className="size-4 shrink-0 text-primary" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="truncate font-medium">{hit.name}</p>
                            <p className="truncate text-xs text-muted-foreground">
                              {hit.active_ingredient ?? "—"}
                              {hit.ean ? ` · EAN ${hit.ean}` : ""}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 tabular">
                          <BadgeClasse classification={hit.classification} />
                          <span className="text-xs text-muted-foreground">
                            {formatQuantity(hit.sellable_balance)} un.
                          </span>
                          <span className="font-medium text-foreground">
                            {formatBRL(hit.sale_price)}
                          </span>
                        </div>
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}

                <Command.Group
                  heading="Telas do sistema"
                  className="mt-1 px-1 py-1.5 text-xs font-semibold text-muted-foreground"
                >
                  {[
                    ...ALL_NAV_ITEMS,
                    {
                      title: "Componentes UI (Vitrine)",
                      href: "/dev/componentes",
                      icon: Layers,
                    },
                  ]
                    .filter((item) => {
                      if (!query.trim()) return true;
                      const q = query.toLowerCase().trim();
                      return (
                        item.title.toLowerCase().includes(q) ||
                        item.href.toLowerCase().includes(q)
                      );
                    })
                    .map((item) => {
                      const Icon = item.icon;
                      return (
                        <Command.Item
                          key={item.href}
                          value={`nav-${item.href}`}
                          onSelect={() => navigateTo(item.href)}
                          className="mt-1 flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm text-foreground aria-selected:bg-accent aria-selected:text-accent-foreground"
                        >
                          <div className="flex items-center gap-2.5">
                            <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span>{item.title}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <span>{item.href}</span>
                            <ArrowRight className="size-3.5" aria-hidden="true" />
                          </div>
                        </Command.Item>
                      );
                    })}
                </Command.Group>

                <Command.Group
                  heading="Ações rápidas"
                  className="mt-1 px-1 py-1.5 text-xs font-semibold text-muted-foreground"
                >
                  <Command.Item
                    value="action-toggle-theme"
                    onSelect={() => {
                      toggleTheme();
                      handleOpenChange(false);
                    }}
                    className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-foreground aria-selected:bg-accent aria-selected:text-accent-foreground"
                  >
                    {theme === "dark" ? (
                      <Sun className="size-4 text-muted-foreground" aria-hidden="true" />
                    ) : (
                      <Moon className="size-4 text-muted-foreground" aria-hidden="true" />
                    )}
                    <span>
                      Alternar para tema {theme === "dark" ? "claro" : "escuro"}
                    </span>
                  </Command.Item>
                </Command.Group>
              </Command.List>
            </Command>
          </m.div>
        </div>
      )}
    </AnimatePresence>
  );
}
