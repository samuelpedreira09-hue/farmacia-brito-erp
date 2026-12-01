"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, m } from "motion/react";
import { Layers, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { BrandMark } from "./brand-mark";
import { NAV_ENTRIES, type NavItem } from "@/lib/ui/navigation";
import { cn } from "@/lib/utils";

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function isRouteActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function SidebarNavItem({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      title={collapsed ? item.title : undefined}
      className={cn(
        "group relative flex min-h-11 lg:min-h-9 items-center gap-3 rounded-lg px-2.5 text-sm font-medium transition-colors outline-none",
        "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        collapsed && "justify-center px-0",
        active
          ? "text-sidebar-accent-foreground"
          : "text-sidebar-foreground/80 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
      )}
    >
      {active && (
        <m.span
          layoutId="sidebar-active-indicator"
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
          className="absolute inset-0 rounded-lg bg-sidebar-accent border border-sidebar-border shadow-xs"
          aria-hidden="true"
        />
      )}
      <Icon
        className={cn(
          "relative z-10 size-4 shrink-0 transition-colors",
          active ? "text-primary" : "text-muted-foreground group-hover:text-sidebar-foreground",
        )}
        aria-hidden="true"
      />
      {!collapsed && (
        <span className="relative z-10 flex-1 truncate">{item.title}</span>
      )}
      {!collapsed && item.shortcut && (
        <kbd className="relative z-10 hidden rounded border border-sidebar-border bg-background/70 px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground xl:inline-block">
          {item.shortcut}
        </kbd>
      )}
    </Link>
  );
}

function SidebarContent({
  collapsed,
  onToggleCollapse,
  onNavigate,
  isMobile = false,
}: {
  collapsed: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
  isMobile?: boolean;
}) {
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div
        className={cn(
          "flex h-14 shrink-0 items-center border-b border-sidebar-border px-3",
          collapsed ? "justify-center" : "justify-between",
        )}
      >
        <Link
          href="/"
          onClick={onNavigate}
          className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <BrandMark collapsed={collapsed} />
        </Link>
        {isMobile ? (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Fechar menu"
            className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <X className="size-5" />
          </button>
        ) : (
          !collapsed &&
          onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Recolher menu lateral"
              title="Recolher menu lateral"
              className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            >
              <PanelLeftClose className="size-4" />
            </button>
          )
        )}
      </div>

      <nav
        aria-label="Navegação principal"
        className="flex-1 space-y-1 overflow-y-auto px-2.5 py-3"
      >
        {NAV_ENTRIES.map((entry) => {
          if (entry.kind === "item") {
            return (
              <SidebarNavItem
                key={entry.item.href}
                item={entry.item}
                active={isRouteActive(pathname, entry.item.href)}
                collapsed={collapsed}
                onNavigate={onNavigate}
              />
            );
          }

          return (
            <div key={entry.group.id} className="pt-2">
              {!collapsed ? (
                <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  {entry.group.label}
                </p>
              ) : (
                <div className="mx-2 my-1.5 h-px bg-sidebar-border" aria-hidden="true" />
              )}
              <div className="space-y-0.5">
                {entry.group.items.map((sub) => (
                  <SidebarNavItem
                    key={sub.href}
                    item={sub}
                    active={isRouteActive(pathname, sub.href)}
                    collapsed={collapsed}
                    onNavigate={onNavigate}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-sidebar-border p-2.5 space-y-1">
        <SidebarNavItem
          item={{
            title: "Componentes UI",
            href: "/dev/componentes",
            icon: Layers,
          }}
          active={isRouteActive(pathname, "/dev/componentes")}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
        {!isMobile && collapsed && onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expandir menu lateral"
            title="Expandir menu lateral"
            className="flex min-h-9 w-full items-center justify-center rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <PanelLeftOpen className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  return (
    <>
      <aside
        className={cn(
          "hidden lg:flex lg:shrink-0 lg:flex-col border-r border-sidebar-border transition-[width] duration-200 ease-out",
          collapsed ? "lg:w-16" : "lg:w-64",
        )}
      >
        <SidebarContent collapsed={collapsed} onToggleCollapse={onToggleCollapse} />
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <m.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={onCloseMobile}
              className="fixed inset-0 bg-foreground/30 backdrop-blur-[1px]"
              aria-hidden="true"
            />
            <m.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 36 }}
              className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-sidebar-border shadow-lg"
            >
              <SidebarContent
                collapsed={false}
                onNavigate={onCloseMobile}
                isMobile
              />
            </m.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
