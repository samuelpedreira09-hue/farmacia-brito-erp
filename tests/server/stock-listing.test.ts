import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { registerEntryInput, type Database } from "../../src/lib/contracts";
import { runAction, unwrap } from "../../src/server/actions/run-action";
import { listLotRows, listMovementRows } from "../../src/server/stock/lists";

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

function client(rows: object[], range: string) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify(rows), {
    headers: { "content-type": "application/json", "content-range": range },
  }));
  const db = createClient<Database>("https://supabase.test", "test-key", {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { db, fetch };
}

describe("Listagens paginadas no PostgREST", () => {
  it("filtra e pagina lotes no banco com desempate e contagem exata", async () => {
    const { db, fetch } = client([{ lot_number: "A_20%", product_active: true, search_text: "a_20%" }], "10-10/11");
    const result = await listLotRows(db, {
      page: 2, pageSize: 10, sort: [{ id: "balance", desc: true }, { id: "invalid", desc: false }],
      q: "A_20%", expiry_status: ["critical"], only_with_balance: true,
    });
    expect(result).toEqual({ rows: [{ lot_number: "A_20%" }], total: 11, page: 2, pageSize: 10 });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, options] = fetch.mock.calls[0];
    const request = new URL(String(url));
    expect(request.pathname).toBe("/rest/v1/v_lot_rows");
    expect(request.searchParams.get("offset")).toBe("10");
    expect(request.searchParams.get("limit")).toBe("10");
    expect(request.searchParams.get("order")).toBe("balance.desc,lot_id.asc");
    expect(request.searchParams.get("balance")).toBe("gt.0");
    expect(request.searchParams.get("expiry_status")).toBe("in.(critical)");
    expect(request.searchParams.get("search_text")).toBe("ilike.%a\\_20\\%%");
    expect(new Headers(options?.headers).get("prefer")).toContain("count=exact");
  });

  it("aplica o intervalo de datas da Bahia ao extrato", async () => {
    const { db, fetch } = client([], "*/0");
    const result = await listMovementRows(db, {
      page: 1, pageSize: 20, sort: [], from: "2026-12-01", to: "2026-12-01", types: ["sale"],
    });
    expect(result).toEqual({ rows: [], total: 0, page: 1, pageSize: 20 });
    expect(fetch).toHaveBeenCalledTimes(1);
    const request = new URL(String(fetch.mock.calls[0][0]));
    expect(request.pathname).toBe("/rest/v1/v_movement_rows");
    expect(request.searchParams.getAll("occurred_at")).toEqual(["gte.2026-12-01T00:00:00-03:00", "lt.2026-12-02T00:00:00-03:00"]);
    expect(request.searchParams.get("type")).toBe("in.(sale)");
    expect(request.searchParams.get("order")).toBe("occurred_at.desc,id.desc");
  });
});

describe("Erros SQLSTATE", () => {
  it("mantém a mensagem de negócio e substitui mensagens internas", async () => {
    const error = (code: string, message: string) => Promise.resolve({ data: null, error: { code, message } });
    await expect(unwrap(error("P0002", "Lote A vencido."))).rejects.toMatchObject({
      code: "LOT_EXPIRED", message: "Lote A vencido.",
    });
    await expect(unwrap(error("42501", "policy stock_movements_insert"))).rejects.toMatchObject({
      code: "FORBIDDEN", message: "Seu perfil não tem permissão para esta operação.",
    });
  });
});

it("preserva mensagens de validação do contrato em português", async () => {
  const operation = vi.fn();
  const result = await runAction(registerEntryInput, {
    product_id: crypto.randomUUID(), lot_number: " ", expires_on: "2027-01-01", quantity: 0,
  }, operation);
  expect(result).toMatchObject({
    ok: false,
    error: {
      code: "VALIDATION",
      fieldErrors: {
        lot_number: ["Informe o lote"],
        quantity: ["Quantidade deve ser maior que zero"],
      },
    },
  });
  expect(operation).not.toHaveBeenCalled();
});
