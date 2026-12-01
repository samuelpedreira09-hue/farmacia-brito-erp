import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  Bell,
  CalendarClock,
  ClipboardCheck,
  LayoutDashboard,
  Package,
  PackagePlus,
  Pill,
  Settings,
  ShieldAlert,
  ShoppingCart,
} from "lucide-react";

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  shortcut?: string;
}

export interface NavGroup {
  id: string;
  label: string;
  icon: LucideIcon;
  items: NavItem[];
}

export type NavEntry =
  | { kind: "item"; item: NavItem }
  | { kind: "group"; group: NavGroup };

export const NAV_ENTRIES: NavEntry[] = [
  {
    kind: "item",
    item: {
      title: "Visão geral",
      href: "/",
      icon: LayoutDashboard,
    },
  },
  {
    kind: "item",
    item: {
      title: "Alertas",
      href: "/alertas",
      icon: Bell,
    },
  },
  {
    kind: "group",
    group: {
      id: "estoque",
      label: "Estoque",
      icon: Package,
      items: [
        {
          title: "Produtos",
          href: "/estoque/produtos",
          icon: Pill,
        },
        {
          title: "Lotes & Validade",
          href: "/estoque/lotes",
          icon: CalendarClock,
        },
        {
          title: "Entradas",
          href: "/estoque/entradas",
          icon: PackagePlus,
          shortcut: "F4",
        },
        {
          title: "Inventário",
          href: "/estoque/inventario",
          icon: ClipboardCheck,
        },
      ],
    },
  },
  {
    kind: "item",
    item: {
      title: "Vendas / Balcão",
      href: "/balcao",
      icon: ShoppingCart,
    },
  },
  {
    kind: "item",
    item: {
      title: "Controlados",
      href: "/controlados",
      icon: ShieldAlert,
    },
  },
  {
    kind: "item",
    item: {
      title: "Relatórios",
      href: "/relatorios",
      icon: BarChart3,
    },
  },
  {
    kind: "item",
    item: {
      title: "Configurações",
      href: "/configuracoes",
      icon: Settings,
    },
  },
];

export const ALL_NAV_ITEMS: NavItem[] = NAV_ENTRIES.flatMap((entry) =>
  entry.kind === "item" ? [entry.item] : entry.group.items,
);
