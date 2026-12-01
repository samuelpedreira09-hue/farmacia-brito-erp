import { Cross } from "lucide-react";
import { cn } from "@/lib/utils";

export function BrandMark({
  collapsed = false,
  className,
}: {
  collapsed?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div
        className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm"
        aria-hidden="true"
      >
        <Cross className="size-4 stroke-[2.5]" />
      </div>
      {!collapsed && (
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm font-semibold tracking-tight text-foreground">
            Farmácia Brito
          </p>
          <p className="truncate text-[11px] font-medium text-muted-foreground">
            Gestão &amp; Validade
          </p>
        </div>
      )}
    </div>
  );
}
