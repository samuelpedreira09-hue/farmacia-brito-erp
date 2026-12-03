"use client";

import { useId, useMemo, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ClipboardCheck, Loader2, RotateCw, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { formatDate, formatDateTime, formatQuantity, type InventoryDetail, type InventoryLine, type LotRow } from "@/lib/contracts";
import { BadgeValidade } from "@/components/badge-validade";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ScannerInput } from "@/components/scanner-input";
import { Button } from "@/components/ui/button";
import { errorMessage, unwrapResult } from "@/lib/ui/action-error";
import { callAction } from "@/lib/ui/api";
import { parseIntegerBR } from "@/lib/ui/parse-number";
import { actionQuery, invalidateStockViews } from "@/lib/ui/queries";
import { useSession } from "@/lib/ui/use-session";
import { useSingleFlight } from "@/lib/ui/use-single-flight";
import { cn } from "@/lib/utils";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LAST_KEY = "fb:last-inventory";

export interface DiffSummary {
  counted: number;
  pending: number;
  withDiff: number;
  plus: number;
  minus: number;
}

export function summarize(lines: InventoryLine[]): DiffSummary {
  const s: DiffSummary = { counted: 0, pending: 0, withDiff: 0, plus: 0, minus: 0 };
  for (const l of lines) {
    if (l.counted === null) {
      s.pending++;
      continue;
    }
    s.counted++;
    const d = l.difference ?? 0;
    if (d !== 0) s.withDiff++;
    if (d > 0) s.plus += d;
    if (d < 0) s.minus += d;
  }
  return s;
}

const noopSubscribe = () => () => {};

function readLast(): string | null {
  try {
    const v = window.localStorage.getItem(LAST_KEY);
    return v && UUID_RE.test(v) ? v : null;
  } catch {
    return null;
  }
}
function writeLast(id: string | null) {
  try {
    if (id) window.localStorage.setItem(LAST_KEY, id);
    else window.localStorage.removeItem(LAST_KEY);
  } catch {
    // conveniência por navegador; sem storage segue funcionando pela URL
  }
}

export function InventoryView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const param = searchParams.get("inv");
  const countId = param && UUID_RE.test(param) ? param : null;

  function open(id: string | null) {
    writeLast(id);
    router.replace(id ? `${pathname}?inv=${id}` : pathname, { scroll: false });
  }

  return (
    <section className="mx-auto max-w-6xl space-y-5" aria-labelledby="inventory-title">
      <header className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">
          <ClipboardCheck className="size-5" />
        </div>
        <div>
          <h1 id="inventory-title" className="text-xl font-semibold tracking-tight text-foreground">
            Inventário
          </h1>
          <p className="text-sm text-muted-foreground">Contagem por lote. Ao fechar, as diferenças viram movimentações de inventário.</p>
        </div>
      </header>
      {countId ? <InventorySession countId={countId} onExit={() => open(null)} /> : <StartInventory onStarted={open} />}
    </section>
  );
}

function StartInventory({ onStarted }: { onStarted: (id: string) => void }) {
  const inputId = useId();
  const [description, setDescription] = useState("");
  const [touched, setTouched] = useState(false);
  // Lido só no cliente (SSR = null), sem divergência de hidratação.
  const last = useSyncExternalStore(noopSubscribe, readLast, () => null);
  const start = useMutation({
    mutationFn: async (value: string) => unwrapResult(await callAction("inventory.start", { description: value })),
    onSuccess: (row) => onStarted(row.id),
  });
  const trimmed = description.trim();
  const invalid = trimmed.length < 3;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <form
        className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm"
        aria-label="Iniciar inventário"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (!invalid) start.mutate(trimmed);
        }}
      >
        <h2 className="text-sm font-semibold text-foreground">Iniciar inventário</h2>
        <div className="space-y-1.5">
          <label htmlFor={inputId} className="text-sm font-medium text-foreground">
            Descrição
          </label>
          <input
            id={inputId}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={120}
            placeholder="Ex.: Gôndola G01"
            aria-invalid={(touched && invalid) || undefined}
            className="block h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive"
          />
          {touched && invalid && <p className="text-xs text-destructive">Descreva o inventário (ex.: Gôndola G01)</p>}
        </div>
        {start.isError && (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(start.error, "Não foi possível iniciar o inventário.")}
          </p>
        )}
        <Button type="submit" className="h-10" disabled={start.isPending}>
          {start.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          Iniciar contagem
        </Button>
      </form>
      {last && (
        <div className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm shadow-sm">
          <h2 className="font-semibold text-foreground">Continuar o último inventário</h2>
          <p className="text-muted-foreground">Este navegador lembra o último inventário aberto.</p>
          <Button variant="outline" className="h-10" onClick={() => onStarted(last)}>
            Retomar contagem
          </Button>
        </div>
      )}
    </div>
  );
}

function InventorySession({ countId, onExit }: { countId: string; onExit: () => void }) {
  const client = useQueryClient();
  const session = useSession();
  const detail = useQuery(actionQuery("inventory.get", { count_id: countId }));
  const [picked, setPicked] = useState<{ product_id: string; name: string; lots: LotRow[] } | null>(null);
  const [lot, setLot] = useState<{ lot_id: string; label: string; system: number } | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [closeOpen, setCloseOpen] = useState(false);
  const [closedResult, setClosedResult] = useState<number | null>(null);
  const [scannerKey, setScannerKey] = useState(0);

  const lookup = useMutation({
    mutationFn: async (ean: string) => {
      const product = unwrapResult(await callAction("products.getByEan", { ean }));
      if (!product) return { ean, product: null, lots: [] as LotRow[] };
      const lots = unwrapResult(
        await callAction("stock.listLots", { product_id: product.id, only_with_balance: true, page: 1, pageSize: 50, sort: [{ id: "expires_on", desc: false }] }),
      );
      return { ean, product, lots: lots.rows };
    },
    onSuccess: ({ ean, product, lots }) => {
      setLot(null);
      if (!product) {
        setPicked(null);
        setScanError(`Nenhum produto ativo com o EAN ${ean}.`);
        return;
      }
      setScanError(null);
      setPicked({ product_id: product.id, name: product.name, lots });
    },
    onError: (e) => setScanError(errorMessage(e, "Não foi possível buscar o produto.")),
  });

  const refreshScanner = () => setScannerKey((k) => k + 1);

  const lines = useMemo(() => detail.data?.lines ?? [], [detail.data]);
  const summary = summarize(lines);
  const diffProducts = [...new Set(lines.filter((l) => (l.difference ?? 0) !== 0).map((l) => l.product_id))];
  const classes = useQueries({
    queries: closeOpen ? diffProducts.map((id) => ({ ...actionQuery("products.get", { id }), staleTime: 60_000 })) : [],
  });
  const restricted = classes
    .map((q) => q.data?.product)
    .filter((p): p is NonNullable<typeof p> => !!p && (p.classification === "controlled" || p.classification === "antimicrobial"));
  const isRt = session.data?.profile.role === "pharmacist";

  const { run: runCloseOnce } = useSingleFlight();
  const close = useMutation({
    mutationFn: async () => unwrapResult(await callAction("inventory.close", { count_id: countId })),
    onSuccess: async (out) => {
      setClosedResult(out.movements.length);
      setCloseOpen(false);
      toast.success("Inventário fechado.");
      await Promise.all([invalidateStockViews(client), client.invalidateQueries({ queryKey: ["inventory"] })]);
    },
  });

  if (detail.isPending) {
    return (
      <div className="space-y-3" role="status" aria-busy="true" aria-label="Carregando inventário">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
    );
  }
  if (detail.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 rounded-xl border border-expiry-expired-border bg-expiry-expired-bg/40 p-4 text-sm">
        <p>{errorMessage(detail.error, "Não foi possível abrir o inventário.")}</p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void detail.refetch()}>
            <RotateCw className="size-3.5" aria-hidden="true" />
            Tentar novamente
          </Button>
          <Button variant="ghost" size="sm" onClick={onExit}>
            Iniciar outro
          </Button>
        </div>
      </div>
    );
  }

  const inv = detail.data as InventoryDetail;
  const isOpen = inv.status === "open";

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="text-sm">
          <p className="text-base font-semibold text-foreground">{inv.description}</p>
          <p className="text-muted-foreground">
            {isOpen ? "Aberto" : inv.status === "closed" ? "Fechado" : "Cancelado"} · iniciado em {formatDateTime(inv.started_at)}
            {inv.started_by_name && ` por ${inv.started_by_name}`}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" className="h-10" onClick={onExit}>
            {isOpen ? "Sair (continua aberto)" : "Novo inventário"}
          </Button>
          {isOpen && (
            <Button className="h-10" onClick={() => setCloseOpen(true)} disabled={summary.counted === 0}>
              Fechar inventário
            </Button>
          )}
        </div>
      </div>

      {closedResult !== null && (
        <p role="status" className="rounded-lg border border-expiry-ok-border bg-expiry-ok-bg/40 px-3 py-2 text-sm text-foreground">
          Inventário fechado: {formatQuantity(closedResult)} {closedResult === 1 ? "ajuste registrado" : "ajustes registrados"}.
        </p>
      )}

      {isOpen && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,420px)_1fr]">
          <div className="space-y-3">
            <ScannerInput key={scannerKey} autoFocus onScan={(ean) => lookup.mutate(ean)} disabled={lookup.isPending} />
            {lookup.isPending && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Buscando lotes…
              </p>
            )}
            {scanError && (
              <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {scanError}
              </p>
            )}
          </div>
          <div className="space-y-3">
            {picked && !lot && (
              <div className="rounded-xl border border-border bg-card p-4 shadow-sm" data-slot="inventory-lot-picker">
                <p className="text-sm font-semibold text-foreground">{picked.name}: escolha o lote (FEFO)</p>
                {picked.lots.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">Nenhum lote com saldo no sistema para este produto.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {picked.lots.map((l) => (
                      <li key={l.lot_id}>
                        <button
                          type="button"
                          onClick={() => setLot({ lot_id: l.lot_id, label: `${picked.name} · lote ${l.lot_number}`, system: l.balance })}
                          className="flex min-h-11 w-full items-center gap-3 rounded-lg border border-border px-3 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="font-mono text-xs">{l.lot_number}</span>
                          <BadgeValidade expiresOn={l.expires_on} showDate />
                          <span className="ml-auto text-xs text-muted-foreground tabular">sistema: {formatQuantity(l.balance)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {lot && (
              <CountForm
                key={lot.lot_id}
                countId={countId}
                lot={lot}
                current={lines.find((l) => l.lot_id === lot.lot_id)?.counted ?? null}
                onDone={async () => {
                  await client.invalidateQueries({ queryKey: ["inventory"] });
                  setLot(null);
                  setPicked(null);
                  refreshScanner();
                }}
                onCancel={() => {
                  setLot(null);
                  refreshScanner();
                }}
              />
            )}
          </div>
        </div>
      )}

      <InventoryLines lines={lines} editable={isOpen} onEdit={(l) => setLot({ lot_id: l.lot_id, label: `${l.product_name} · lote ${l.lot_number}`, system: l.system_balance })} />

      <ConfirmDialog
        open={closeOpen}
        onOpenChange={setCloseOpen}
        title="Fechar o inventário?"
        description="As diferenças dos lotes contados viram movimentações de inventário (usuário, data e motivo). Lotes não contados não são alterados."
        confirmLabel="Fechar inventário"
        pending={close.isPending}
        onConfirm={() => void runCloseOnce(() => close.mutateAsync())}
      >
        <div className="space-y-3 text-sm" data-slot="inventory-close-summary">
          <ul className="space-y-1 text-foreground">
            <li>
              {formatQuantity(summary.counted)} {summary.counted === 1 ? "lote contado" : "lotes contados"} · {formatQuantity(summary.pending)} sem contagem
            </li>
            <li>
              {formatQuantity(summary.withDiff)} com diferença: <span className="text-expiry-ok">+{formatQuantity(summary.plus)}</span> /{" "}
              <span className="text-expiry-expired">{formatQuantity(summary.minus)}</span> un.
            </li>
          </ul>
          {restricted.length > 0 && (
            <p role="status" data-slot="inventory-rt-warning" className="flex items-start gap-2 rounded-lg border border-class-controlled/30 bg-class-controlled-bg/40 p-2.5 text-foreground">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                Diferença em controlado/antimicrobiano ({restricted.map((p) => p.name).join(", ")}) exige o farmacêutico RT.
                {!isRt && " Com o seu perfil o fechamento será recusado: peça ao RT para fechar."}
              </span>
            </p>
          )}
          {close.isError && (
            <p role="alert" className="text-destructive">
              {errorMessage(close.error, "Não foi possível fechar o inventário.")}
            </p>
          )}
        </div>
      </ConfirmDialog>
    </div>
  );
}

function CountForm({
  countId,
  lot,
  current,
  onDone,
  onCancel,
}: {
  countId: string;
  lot: { lot_id: string; label: string; system: number };
  current: number | null;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const inputId = useId();
  const [value, setValue] = useState(current === null ? "" : String(current));
  const [error, setError] = useState<string | null>(null);
  const record = useMutation({
    mutationFn: async (counted: number) => unwrapResult(await callAction("inventory.recordCount", { count_id: countId, lot_id: lot.lot_id, counted })),
    onSuccess: onDone,
  });

  return (
    <form
      className="space-y-3 rounded-xl border border-primary/40 bg-card p-4 shadow-sm"
      aria-label={`Contagem de ${lot.label}`}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = parseIntegerBR(value);
        if (!parsed.ok) return setError(parsed.message);
        if (parsed.value === undefined) return setError("Informe a quantidade contada");
        setError(null);
        record.mutate(parsed.value);
      }}
    >
      <p className="text-sm font-semibold text-foreground">{lot.label}</p>
      <p className="text-xs text-muted-foreground">Saldo no sistema: {formatQuantity(lot.system)} un.</p>
      <div className="flex items-end gap-2">
        <div className="flex-1 space-y-1.5">
          <label htmlFor={inputId} className="text-sm font-medium text-foreground">
            Quantidade contada
          </label>
          <input
            id={inputId}
            autoFocus
            inputMode="numeric"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-invalid={error ? true : undefined}
            className="block h-11 w-full rounded-lg border border-input bg-background px-3 text-lg tabular focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive"
          />
        </div>
        <Button type="submit" className="h-11" disabled={record.isPending}>
          {record.isPending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          Registrar
        </Button>
        <Button type="button" variant="ghost" className="h-11" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {record.isError && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(record.error, "Não foi possível registrar a contagem.")}
        </p>
      )}
    </form>
  );
}

function diffClass(d: number | null): string {
  if (d === null) return "text-muted-foreground";
  if (d === 0) return "text-expiry-ok";
  return d < 0 ? "text-expiry-expired font-semibold" : "text-expiry-critical font-semibold";
}

function InventoryLines({ lines, editable, onEdit }: { lines: InventoryLine[]; editable: boolean; onEdit: (l: InventoryLine) => void }) {
  if (lines.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground" data-slot="inventory-empty">
        Nenhum lote contado ainda. Bipe um produto para começar.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
      <table className="w-full text-sm" data-slot="inventory-lines">
        <caption className="sr-only">Lotes do inventário: sistema, contado e diferença</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">Produto</th>
            <th scope="col" className="px-3 py-2 font-medium">Lote</th>
            <th scope="col" className="px-3 py-2 font-medium">Validade</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Sistema</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Contado</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Diferença</th>
            {editable && <th scope="col" className="px-3 py-2"><span className="sr-only">Ações</span></th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.lot_id} className="border-b border-border/60 last:border-0">
              <td className="px-3 py-2 text-foreground">{l.product_name}</td>
              <td className="px-3 py-2 font-mono text-xs">{l.lot_number}</td>
              <td className="px-3 py-2">{formatDate(l.expires_on)}</td>
              <td className="px-3 py-2 text-right tabular">{formatQuantity(l.system_balance)}</td>
              <td className="px-3 py-2 text-right tabular">{l.counted === null ? "—" : formatQuantity(l.counted)}</td>
              <td className={cn("px-3 py-2 text-right tabular", diffClass(l.difference))} data-slot="inventory-diff">
                {l.difference === null ? "não contado" : l.difference > 0 ? `+${formatQuantity(l.difference)}` : formatQuantity(l.difference)}
              </td>
              {editable && (
                <td className="px-3 py-1.5 text-right">
                  <Button variant="ghost" size="sm" onClick={() => onEdit(l)} aria-label={`${l.counted === null ? "Contar" : "Recontar"} ${l.product_name} lote ${l.lot_number}`}>
                    {l.counted === null ? "Contar" : "Recontar"}
                  </Button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
