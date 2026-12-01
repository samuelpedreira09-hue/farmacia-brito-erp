import { Lock, Pill, ShieldAlert, Sparkles, Tag, type LucideIcon } from "lucide-react";
import { PRODUCT_CLASS_LABEL, type ControlledList, type ProductClass } from "@/lib/contracts";
import { cn } from "@/lib/utils";

const CLASS_STYLE: Record<
  ProductClass,
  {
    className: string;
    icon: LucideIcon;
  }
> = {
  free: {
    className: "bg-muted text-muted-foreground border-border",
    icon: Tag,
  },
  red_label: {
    className: "bg-class-red-label-bg text-class-red-label border-class-red-label/25",
    icon: Pill,
  },
  controlled: {
    className: "bg-class-controlled-bg text-class-controlled border-class-controlled-bg",
    icon: Lock,
  },
  antimicrobial: {
    className: "bg-class-antimicrobial-bg text-class-antimicrobial border-class-antimicrobial/25",
    icon: ShieldAlert,
  },
  glp1: {
    className: "bg-class-glp1-bg text-class-glp1 border-class-glp1/25",
    icon: Sparkles,
  },
};

export interface BadgeClasseProps {
  classification: ProductClass;
  controlledList?: ControlledList | null;
  className?: string;
}

export function BadgeClasse({
  classification,
  controlledList,
  className,
}: BadgeClasseProps) {
  const { className: styleClass, icon: Icon } = CLASS_STYLE[classification];
  const baseLabel =
    classification === "controlled"
      ? controlledList
        ? `Controlado · ${controlledList}`
        : "Controlado"
      : PRODUCT_CLASS_LABEL[classification];

  return (
    <span
      data-slot="badge-classe"
      data-classification={classification}
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        styleClass,
        className,
      )}
    >
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span>{baseLabel}</span>
    </span>
  );
}
