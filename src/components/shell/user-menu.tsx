"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Loader2, LogOut } from "lucide-react";
import { toast } from "sonner";
import { APP_ROLE_LABEL } from "@/lib/contracts";
import { errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { useSession } from "@/lib/ui/use-session";
import { cn } from "@/lib/utils";

function initials(name: string): string {
  const parts = name.replace(/^(dra?\.?)\s+/i, "").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "?";
}

export function UserMenu() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    firstItemRef.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function signOut() {
    setSigningOut(true);
    try {
      unwrapResult(await callAction("auth.signOut"));
      setOpen(false);
      queryClient.clear();
      router.replace("/login");
      router.refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível sair. Tente de novo."));
      setSigningOut(false);
    }
  }

  if (session.isPending) {
    return <div className="h-10 w-10 animate-pulse rounded-lg bg-muted md:w-40" role="status" aria-label="Carregando usuário" />;
  }

  const info = session.data;
  if (!info) return null;
  const { profile } = info;
  const roleLabel = APP_ROLE_LABEL[profile.role];

  return (
    <div ref={rootRef} className="relative" data-slot="user-menu">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Menu do usuário: ${profile.full_name}, ${roleLabel}`}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-10 items-center gap-2 rounded-lg border border-border bg-muted/50 px-1.5 text-left text-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:pr-2.5"
      >
        <span className="flex size-7 items-center justify-center rounded-md bg-primary/10 text-[11px] font-semibold text-primary" aria-hidden="true">
          {initials(profile.full_name)}
        </span>
        <span className="hidden min-w-0 leading-tight md:block">
          <span className="block max-w-40 truncate font-medium text-foreground">{profile.full_name}</span>
          <span className="block text-[11px] text-muted-foreground">{roleLabel}</span>
        </span>
        <ChevronDown className={cn("hidden size-3.5 text-muted-foreground transition-transform md:block", open && "rotate-180")} aria-hidden="true" />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Conta"
          className="absolute right-0 z-40 mt-2 w-64 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg"
        >
          <div className="px-2.5 py-2" role="none">
            <p className="truncate text-sm font-medium text-foreground">{profile.full_name}</p>
            <p className="truncate text-xs text-muted-foreground">{info.email}</p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {roleLabel}
              {profile.crf_number ? ` · CRF-${profile.crf_uf ?? ""} ${profile.crf_number}` : ""}
            </p>
          </div>
          <div className="my-1 h-px bg-border" role="separator" />
          <button
            ref={firstItemRef}
            type="button"
            role="menuitem"
            onClick={() => void signOut()}
            disabled={signingOut}
            className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 text-sm text-foreground hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:opacity-60"
          >
            {signingOut ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <LogOut className="size-4" aria-hidden="true" />}
            {signingOut ? "Saindo…" : "Sair"}
          </button>
        </div>
      )}
    </div>
  );
}
