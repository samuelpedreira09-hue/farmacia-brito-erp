"use client";

import Link from "next/link";
import { Menu, Moon, PackagePlus, Search, Sun } from "lucide-react";
import { useTheme } from "@/components/providers";
import { Button } from "@/components/ui/button";

interface TopbarProps {
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
}

export function Topbar({ onOpenMobileMenu, onOpenCommandPalette }: TopbarProps) {
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-card/95 px-3 backdrop-blur-xs lg:px-6">
      <button
        type="button"
        onClick={onOpenMobileMenu}
        aria-label="Abrir menu lateral"
        className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
      >
        <Menu className="size-5" />
      </button>

      <button
        type="button"
        onClick={onOpenCommandPalette}
        aria-label="Busca global e paleta de comandos (Ctrl+K ou F2)"
        className="flex min-h-10 flex-1 max-w-lg items-center gap-2.5 rounded-lg border border-input bg-background px-3 text-left text-sm text-muted-foreground transition-colors hover:border-ring/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="flex-1 truncate">
          Buscar produto, princípio ativo ou EAN...
        </span>
        <span className="hidden items-center gap-1 sm:inline-flex">
          <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
            F2
          </kbd>
          <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
            Ctrl+K
          </kbd>
        </span>
      </button>

      <div className="ml-auto flex items-center gap-2">
        <Link
          href="/estoque/entradas"
          className="hidden sm:inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-secondary px-3 text-sm font-medium text-secondary-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PackagePlus className="size-4 shrink-0" aria-hidden="true" />
          <span>Nova entrada</span>
          <kbd className="hidden rounded border border-border bg-background/70 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground md:inline-block">
            F4
          </kbd>
        </Link>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Alternar para tema claro" : "Alternar para tema escuro"}
          title={theme === "dark" ? "Tema claro" : "Tema escuro"}
          className="size-10"
        >
          {theme === "dark" ? (
            <Sun className="size-4" aria-hidden="true" />
          ) : (
            <Moon className="size-4" aria-hidden="true" />
          )}
        </Button>

        <div
          className="hidden md:flex items-center gap-2 rounded-lg border border-border bg-muted/50 px-2.5 py-1.5 text-xs"
          title="Perfil ativo (mock)"
        >
          <span className="size-2 rounded-full bg-expiry-ok" aria-hidden="true" />
          <span className="font-medium text-foreground">Balcão · RT</span>
        </div>
      </div>
    </header>
  );
}
