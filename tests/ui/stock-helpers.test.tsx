import { describe, expect, it } from "vitest";
import type { Alert, MovementRow } from "@/lib/contracts";
import { parseStatusParam } from "@/components/stock/lots-view";
import { canReverse } from "@/components/stock/lot-drawer";
import { alertHref, groupAlerts } from "@/components/alerts/alerts-view";

describe("Lotes — ?status=", () => {
  it("aceita faixas válidas na ordem canônica e ignora o resto", () => {
    expect(parseStatusParam("expired")).toEqual(["expired"]);
    expect(parseStatusParam("ok, critical,xyz,expired")).toEqual(["expired", "critical", "ok"]);
    expect(parseStatusParam(null)).toEqual([]);
    expect(parseStatusParam("")).toEqual([]);
  });
});

const mv = (id: number, reverses: number | null = null) =>
  ({ id, reverses_movement_id: reverses }) as unknown as MovementRow;

describe("Extrato — estorno", () => {
  it("não estorna estorno nem movimento já estornado", () => {
    const rows = [mv(3, 1), mv(2), mv(1)];
    expect(canReverse(rows[0]!, rows)).toBe(false); // é estorno
    expect(canReverse(rows[2]!, rows)).toBe(false); // já estornado pelo #3
    expect(canReverse(rows[1]!, rows)).toBe(true);
  });
});

const alert = (over: Partial<Alert>): Alert => ({
  kind: "below_min",
  product_id: "10000000-0000-4000-8000-000000000001",
  product_name: "Dipirona",
  lot_id: null,
  lot_number: null,
  expires_on: null,
  days_to_expiry: null,
  balance: 3,
  min_stock: 10,
  severity: "medium",
  ...over,
});

describe("Alertas", () => {
  it("agrupa por tipo na ordem de urgência e omite grupos vazios", () => {
    const groups = groupAlerts([
      alert({ kind: "expiry_warning", lot_id: "l3", lot_number: "C" }),
      alert({ kind: "below_min" }),
      alert({ kind: "expired_with_stock", lot_id: "l1", lot_number: "A" }),
    ]);
    expect(groups.map((g) => g.kind)).toEqual(["expired_with_stock", "below_min", "expiry_warning"]);
  });

  it("lote vai para Lotes filtrado pela faixa e pelo número; produto abre o cadastro", () => {
    expect(alertHref(alert({ kind: "expired_with_stock", lot_id: "l1", lot_number: "LOT 1" }))).toBe(
      "/estoque/lotes?status=expired&q=LOT+1",
    );
    expect(alertHref(alert({ kind: "expiry_critical", lot_id: "l2", lot_number: "B" }))).toBe("/estoque/lotes?status=critical&q=B");
    expect(alertHref(alert({ kind: "out_of_stock" }))).toBe("/estoque/produtos?id=10000000-0000-4000-8000-000000000001");
  });
});
