"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Minus, Plus, ShieldAlert, ShoppingCart, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { formatBRL, formatQuantity, type ProductClass, type ProductSearchHit } from "@/lib/contracts";
import { BadgeClasse } from "@/components/badge-classe";
import { ScannerInput } from "@/components/scanner-input";
import { Button } from "@/components/ui/button";
import { errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { onProductPicked } from "@/lib/ui/product-picked";
import { invalidateStockViews } from "@/lib/ui/queries";
import { isAnyModalOpen } from "@/lib/ui/use-modal-focus";
import { useSingleFlight } from "@/lib/ui/use-single-flight";
import { cn } from "@/lib/utils";

/** Exigem receita e dispensação pelo RT: nunca entram no carrinho do balcão (ADR-018). */
export const PRESCRIPTION_CLASSES: ProductClass[] = ["controlled", "antimicrobial", "glp1"];
export const PRESCRIPTION_MESSAGE = "Exige receita — encaminhe ao farmacêutico";
export const MAX_LINE_QTY = 999;

export interface CartLine {
  product_id: string;
  name: string;
  ean: string | null;
  presentation: string | null;
  classification: ProductClass;
  unit_price: number;
  quantity: number;
  sellable: number;
}

interface Candidate {
  id: string;
  name: string;
  ean: string | null;
  presentation: string | null;
  classification: ProductClass;
  sale_price: number | null;
  sellable_balance: number;
}

type AddResult = { ok: true; cart: CartLine[] } | { ok: false; reason: "prescription" | "no_price" | "no_stock" | "max" };

/** Regra do balcão: leitura repetida soma 1; bloqueia receita, sem preço, sem saldo e acima de 999. */
export function addToCart(cart: CartLine[], product: Candidate): AddResult {
  if (PRESCRIPTION_CLASSES.includes(product.classification)) return { ok: false, reason: "prescription" };
  if (product.sale_price === null) return { ok: false, reason: "no_price" };
  const existing = cart.find((l) => l.product_id === product.id);
  const nextQty = (existing?.quantity ?? 0) + 1;
  if (nextQty > product.sellable_balance) return { ok: false, reason: "no_stock" };
  if (nextQty > MAX_LINE_QTY) return { ok: false, reason: "max" };
  if (existing) {
    return { ok: true, cart: cart.map((l) => (l.product_id === product.id ? { ...l, quantity: nextQty, sellable: product.sellable_balance } : l)) };
  }
  return {
    ok: true,
    cart: [
      ...cart,
      {
        product_id: product.id,
        name: product.name,
        ean: product.ean,
        presentation: product.presentation,
        classification: product.classification,
        unit_price: product.sale_price,
        quantity: 1,
        sellable: product.sellable_balance,
      },
    ],
  };
}

export function cartTotal(cart: CartLine[]): number {
  return Math.round(cart.reduce((s, l) => s + l.unit_price * l.quantity * 100, 0)) / 100;
}

type Notice = { tone: "block" | "warn"; title: string; detail?: string } | null;

export function CounterView() {
  const client = useQueryClient();
  const [cart, setCartState] = useState<CartLine[]>([]);
  // Fonte da verdade síncrona: leituras em sequência (antes do re-render) somam sobre o carrinho mais recente.
  const cartRef = useRef<CartLine[]>([]);
  const setCart = useCallback((next: CartLine[] | ((current: CartLine[]) => CartLine[])) => {
    cartRef.current = typeof next === "function" ? next(cartRef.current) : next;
    setCartState(cartRef.current);
  }, []);
  const [notice, setNotice] = useState<Notice>(null);
  const [scannerKey, setScannerKey] = useState(0);
  const scannerWrap = useRef<HTMLDivElement>(null);

  const focusScanner = useCallback(() => {
    requestAnimationFrame(() => scannerWrap.current?.querySelector("input")?.focus());
  }, []);

  // Sem efeito colateral dentro do updater do setState: decide com o carrinho atual e depois grava.
  const add = useCallback(
    (product: Candidate) => {
      const result = addToCart(cartRef.current, product);
      if (result.ok) {
        setCart(result.cart);
        setNotice(null);
        return;
      }
      setNotice(
        result.reason === "prescription"
          ? { tone: "block", title: PRESCRIPTION_MESSAGE, detail: `${product.name} não entra na venda do balcão.` }
          : result.reason === "no_price"
            ? { tone: "warn", title: `${product.name} está sem preço de venda.`, detail: "Peça ao gerente para cadastrar o preço." }
            : result.reason === "no_stock"
              ? { tone: "warn", title: `Saldo vendável insuficiente de ${product.name}.`, detail: `Disponível: ${formatQuantity(product.sellable_balance)} un.` }
              : { tone: "warn", title: `Máximo de ${MAX_LINE_QTY} un. por item.` },
      );
    },
    [setCart],
  );

  const lookup = useMutation({
    mutationFn: async (ean: string) => unwrapResult(await callAction("products.getByEan", { ean })),
    onSuccess: (product, ean) => {
      if (!product) {
        setNotice({ tone: "warn", title: `Nenhum produto ativo com o EAN ${ean}.` });
        return;
      }
      add({ ...product, sellable_balance: product.stock.sellable_balance });
    },
    onError: (error) => setNotice({ tone: "warn", title: errorMessage(error, "Não foi possível buscar o produto.") }),
    onSettled: focusScanner,
  });

  // Ctrl+K / F2: produto escolhido na paleta vai para o carrinho (em vez de abrir o cadastro).
  useEffect(
    () =>
      onProductPicked((hit: ProductSearchHit) => {
        add(hit);
        focusScanner();
      }),
    [add, focusScanner],
  );

  const sale = useMutation({
    mutationFn: async (items: { product_id: string; quantity: number }[]) => unwrapResult(await callAction("sales.register", { items })),
    onSuccess: async (out) => {
      toast.success(`Venda registrada · ${formatBRL(out.sale.total_amount)}`);
      setCart([]);
      setNotice(null);
      setScannerKey((k) => k + 1);
      focusScanner();
      await invalidateStockViews(client);
    },
    onError: focusScanner,
  });

  const overStock = cart.filter((l) => l.quantity > l.sellable);
  const canFinish = cart.length > 0 && overStock.length === 0 && !sale.isPending;

  // isPending só vira true no próximo render: o guard síncrono impede a 2ª venda (F9 duplo, duplo clique).
  const { run: runOnce } = useSingleFlight();
  const finish = useCallback(() => {
    if (!canFinish) return;
    const items = cartRef.current.map((l) => ({ product_id: l.product_id, quantity: l.quantity }));
    void runOnce(() => sale.mutateAsync(items));
  }, [canFinish, runOnce, sale]);

  // F9 finaliza (fora de diálogos/paleta).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "F9") return;
      event.preventDefault();
      // F9 segurado gera eventos com repeat: só o primeiro conta.
      if (event.repeat || isAnyModalOpen()) return;
      finish();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finish]);

  const setQty = (productId: string, raw: number) => {
    const quantity = Math.max(1, Math.min(MAX_LINE_QTY, Number.isFinite(raw) ? Math.trunc(raw) : 1));
    setCart((c) => c.map((l) => (l.product_id === productId ? { ...l, quantity } : l)));
  };

  const total = cartTotal(cart);
  const units = cart.reduce((s, l) => s + l.quantity, 0);

  return (
    <section className="mx-auto max-w-6xl space-y-5" aria-labelledby="counter-title">
      <header className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
          <ShoppingCart className="size-5" />
        </div>
        <div>
          <h1 id="counter-title" className="text-xl font-semibold tracking-tight text-foreground">
            Balcão
          </h1>
          <p className="text-sm text-muted-foreground">
            Bipe os produtos. Busca por nome:{" "}
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">Ctrl+K</kbd> ou{" "}
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">F2</kbd>. Finalizar:{" "}
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">F9</kbd>.
          </p>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <div ref={scannerWrap}>
            <ScannerInput key={scannerKey} autoFocus onScan={(ean) => lookup.mutate(ean)} disabled={sale.isPending} />
          </div>

          {notice && (
            <div
              role="alert"
              data-slot="counter-notice"
              data-tone={notice.tone}
              className={cn(
                "flex items-start gap-3 rounded-xl border p-3 text-sm",
                notice.tone === "block" ? "border-class-controlled/40 bg-class-controlled-bg/50" : "border-expiry-critical-border bg-expiry-critical-bg/40",
              )}
            >
              {notice.tone === "block" ? <ShieldAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" /> : <AlertTriangle className="mt-0.5 size-5 shrink-0 text-expiry-critical" aria-hidden="true" />}
              <div className="flex-1">
                <p className="font-semibold text-foreground">{notice.title}</p>
                {notice.detail && <p className="text-muted-foreground">{notice.detail}</p>}
              </div>
              <button type="button" aria-label="Fechar aviso" onClick={() => { setNotice(null); focusScanner(); }} className="rounded p-1 text-muted-foreground hover:text-foreground">
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {lookup.isPending && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Buscando produto…
            </p>
          )}

          {cart.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground" data-slot="cart-empty">
              Carrinho vazio. Bipe o primeiro produto.
            </div>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card shadow-sm" aria-label="Carrinho" data-slot="cart">
              {cart.map((line) => {
                const over = line.quantity > line.sellable;
                return (
                  <li key={line.product_id} className="flex flex-wrap items-center gap-3 px-4 py-3" aria-label={line.name}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-foreground">{line.name}</p>
                      <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        {[line.presentation, line.ean].filter(Boolean).join(" · ")}
                        {line.classification !== "free" && <BadgeClasse classification={line.classification} />}
                      </p>
                      {over && (
                        <p className="text-xs font-medium text-expiry-expired" role="status">
                          Saldo vendável: {formatQuantity(line.sellable)} un.
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button variant="outline" size="icon" className="size-9 pointer-coarse:size-11" aria-label={`Diminuir ${line.name}`} disabled={line.quantity <= 1} onClick={() => setQty(line.product_id, line.quantity - 1)}>
                        <Minus className="size-3.5" aria-hidden="true" />
                      </Button>
                      <input
                        type="number"
                        min={1}
                        max={MAX_LINE_QTY}
                        value={line.quantity}
                        aria-label={`Quantidade de ${line.name}`}
                        aria-invalid={over || undefined}
                        onChange={(e) => setQty(line.product_id, e.target.valueAsNumber)}
                        className="h-9 w-16 rounded-lg border border-input bg-background text-center text-sm tabular aria-invalid:border-destructive"
                      />
                      <Button variant="outline" size="icon" className="size-9 pointer-coarse:size-11" aria-label={`Aumentar ${line.name}`} disabled={line.quantity >= MAX_LINE_QTY} onClick={() => setQty(line.product_id, line.quantity + 1)}>
                        <Plus className="size-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                    <div className="w-28 text-right">
                      <p className="font-semibold tabular text-foreground">{formatBRL(line.unit_price * line.quantity)}</p>
                      <p className="text-xs text-muted-foreground tabular">{formatBRL(line.unit_price)} un.</p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-9 pointer-coarse:size-11"
                      aria-label={`Remover ${line.name}`}
                      onClick={() => {
                        setCart((c) => c.filter((l) => l.product_id !== line.product_id));
                        focusScanner();
                      }}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <aside className="h-fit space-y-4 rounded-xl border border-border bg-card p-4 shadow-sm lg:sticky lg:top-20" aria-label="Resumo da venda">
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-muted-foreground">
              {formatQuantity(cart.length)} {cart.length === 1 ? "item" : "itens"} · {formatQuantity(units)} un.
            </span>
          </div>
          <div>
            <p className="text-xs text-muted-foreground uppercase">Total</p>
            <p className="text-3xl font-semibold tracking-tight tabular text-foreground" data-slot="cart-total" aria-live="polite">
              {formatBRL(total)}
            </p>
          </div>
          {sale.isError && (
            <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {errorMessage(sale.error, "Não foi possível registrar a venda.")}
            </p>
          )}
          {overStock.length > 0 && <p className="text-sm text-expiry-expired">Ajuste as quantidades acima do saldo vendável.</p>}
          <Button className="h-12 w-full text-base" disabled={!canFinish} onClick={finish}>
            {sale.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            Finalizar venda
            <kbd className="ml-2 rounded border border-primary-foreground/30 px-1.5 font-mono text-xs">F9</kbd>
          </Button>
          {cart.length > 0 && (
            <Button
              variant="ghost"
              className="w-full"
              onClick={() => {
                setCart([]);
                setNotice(null);
                focusScanner();
              }}
              disabled={sale.isPending}
            >
              Limpar carrinho
            </Button>
          )}
          <p className="text-xs text-muted-foreground">Saída por FEFO (vence primeiro, sai primeiro). Preço do cadastro.</p>
        </aside>
      </div>
    </section>
  );
}
