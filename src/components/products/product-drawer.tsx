"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { formatBRL, formatQuantity, type GetProductOutput, type Product } from "@/lib/contracts";
import { BadgeClasse } from "@/components/badge-classe";
import { BadgeValidade } from "@/components/badge-validade";
import { Drawer } from "@/components/drawer";
import { Button } from "@/components/ui/button";
import { errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { actionQuery, invalidateStockViews } from "@/lib/ui/queries";
import { useSession } from "@/lib/ui/use-session";
import { cn } from "@/lib/utils";
import { ProductForm, buildUpdatePatch, canEditPrices } from "./product-form";

interface ProductDrawerProps {
  /** id do produto aberto; "new" = cadastro; null = fechado. */
  productId: string | "new" | null;
  onOpenChange: (open: boolean) => void;
  onCreated?: (product: Product) => void;
}

export function ProductDrawer({ productId, onOpenChange, onCreated }: ProductDrawerProps) {
  const client = useQueryClient();
  const session = useSession();
  const role = session.data?.profile.role;
  const isNew = productId === "new";
  const open = productId !== null;
  const [editing, setEditing] = useState(false);

  const detail = useQuery({
    ...actionQuery("products.get", { id: productId }),
    enabled: open && !isNew,
  });

  function close(next: boolean) {
    if (next) return;
    setEditing(false);
    onOpenChange(false);
  }

  const product = detail.data?.product;
  const title = isNew ? "Novo produto" : editing ? "Editar produto" : (product?.name ?? "Produto");

  return (
    <Drawer open={open} onOpenChange={close} title={title} description={!isNew && product ? product.presentation ?? undefined : undefined} size="lg">
      {isNew ? (
        <ProductForm
          mode="create"
          role={role}
          onCancel={() => close(false)}
          onSubmit={async (values) => {
            const created = unwrapResult(await callAction("products.create", values));
            toast.success(`Produto "${created.name}" cadastrado.`);
            await invalidateStockViews(client);
            onCreated?.(created);
          }}
        />
      ) : detail.isPending ? (
        <div className="space-y-3" role="status" aria-busy="true" aria-label="Carregando produto">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      ) : detail.isError ? (
        <div role="alert" className="flex flex-col items-start gap-2 rounded-lg border border-expiry-expired-border bg-expiry-expired-bg/40 p-3 text-sm">
          <p>{errorMessage(detail.error, "Não foi possível carregar o produto.")}</p>
          <Button variant="outline" size="sm" onClick={() => void detail.refetch()}>
            <RotateCw className="size-3.5" aria-hidden="true" />
            Tentar novamente
          </Button>
        </div>
      ) : editing && product ? (
        <ProductForm
          mode="edit"
          product={product}
          role={role}
          onCancel={() => setEditing(false)}
          onSubmit={async (values, active) => {
            const patch = buildUpdatePatch(product, values, active, canEditPrices(role, "edit"));
            if (Object.keys(patch).length > 1) {
              unwrapResult(await callAction("products.update", patch));
              toast.success("Produto atualizado.");
              await invalidateStockViews(client);
            }
            setEditing(false);
          }}
        />
      ) : (
        detail.data && <ProductDetail data={detail.data} onEdit={role === "clerk" ? undefined : () => setEditing(true)} />
      )}
    </Drawer>
  );
}

function ProductDetail({
  data,
  onEdit,
}: {
  data: GetProductOutput;
  onEdit?: () => void;
}) {
  const { product, stock, lots } = data;
  const location = [product.location_aisle, product.location_shelf].filter(Boolean).join(" · ") || "—";
  return (
    <div className="space-y-5" data-slot="product-detail">
      <div className="flex flex-wrap items-center gap-2">
        <BadgeClasse classification={product.classification} controlledList={product.controlled_list} />
        {!product.active && <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">Inativo</span>}
        {onEdit && (
          <Button variant="outline" size="sm" className="ml-auto h-9" onClick={onEdit}>
            <Pencil className="size-3.5" aria-hidden="true" />
            Editar
          </Button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Stat label="Saldo vendável" value={`${formatQuantity(stock.sellable_balance)} un.`} warn={stock.below_min} />
        <Stat label="Saldo total" value={`${formatQuantity(stock.total_balance)} un.`} hint="inclui vencidos" />
        <Stat label="Mínimo" value={`${formatQuantity(stock.min_stock)} un.`} />
      </div>
      {stock.below_min && (
        <p role="status" className="rounded-lg border border-expiry-critical-border bg-expiry-critical-bg/40 px-3 py-2 text-sm text-foreground">
          Abaixo do estoque mínimo: inclua no próximo pedido.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <Info label="EAN" value={product.ean} mono />
        <Info label="Princípio ativo" value={product.active_ingredient} />
        <Info label="Registro ANVISA" value={product.anvisa_registry} mono />
        <Info label="NCM" value={product.ncm} mono />
        <Info label="Preço de venda" value={product.sale_price !== null ? formatBRL(product.sale_price) : null} />
        <Info label="PMC" value={product.pmc !== null ? formatBRL(product.pmc) : null} />
        <Info label="Custo" value={product.cost_price !== null ? formatBRL(product.cost_price) : null} />
        <Info label="Localização" value={location} />
      </dl>

      <section aria-labelledby="product-lots-title">
        <h3 id="product-lots-title" className="text-sm font-semibold text-foreground">
          Lotes com saldo (ordem FEFO)
        </h3>
        {lots.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Nenhum lote com saldo. Registre uma entrada para este produto.</p>
        ) : (
          <ol className="mt-2 divide-y divide-border rounded-lg border border-border" data-slot="product-lots">
            {lots.map((lot, index) => (
              <li key={lot.lot_id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="w-5 text-xs text-muted-foreground tabular">{index + 1}º</span>
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{lot.lot_number}</span>
                <BadgeValidade expiresOn={lot.expires_on} showDate />
                <span className="w-16 text-right font-medium tabular">{formatQuantity(lot.balance)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, hint, warn }: { label: string; value: string; hint?: string; warn?: boolean }) {
  return (
    <div className={cn("rounded-lg border border-border p-3", warn && "border-expiry-critical-border bg-expiry-critical-bg/30")}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-base font-semibold tabular">{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Info({ label, value, mono }: { label: string; value: string | null; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 text-foreground", mono && "font-mono text-xs")}>{value ?? "—"}</dd>
    </div>
  );
}
