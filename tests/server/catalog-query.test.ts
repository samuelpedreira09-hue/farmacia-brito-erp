import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Database } from "../../src/lib/contracts";
import { searchCatalogProducts } from "../../src/server/catalog/repository";

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

function product(id: string, name: string, ean: string | null = null) {
  return { id, name, ean, active_ingredient: null, presentation: null, classification: "free", sale_price: 12, active: true };
}

function mockCatalog(...responses: ReturnType<typeof product>[][]) {
  const requests: URL[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    requests.push(new URL(String(input)));
    const rows = responses[requests.length - 1] ?? [];
    return new Response(JSON.stringify(rows), { headers: { "content-type": "application/json" } });
  });
  const db = createClient<Database>("https://supabase.test", "test-key", {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { db, requests };
}

describe("Busca paginada de candidatos no catálogo", () => {
  it("limita três consultas a produtos ativos e deduplica o resultado", async () => {
    const exact = product("1", "Outro", "123");
    const prefix = product("2", "123 solução");
    const substring = product("3", "Gel 123");
    const { db, requests } = mockCatalog([exact], [prefix], [prefix, substring]);
    expect(await searchCatalogProducts(db, "123", 3)).toEqual([exact, prefix, substring]);
    expect(requests).toHaveLength(3);
    for (const request of requests) {
      expect(request.pathname).toBe("/rest/v1/products");
      expect(request.searchParams.get("active")).toBe("eq.true");
      expect(request.searchParams.get("limit")).toBe("3");
      expect(request.searchParams.has("offset")).toBe(false);
    }
    expect(requests[0].searchParams.get("ean")).toBe("eq.123");
    expect(requests[1].searchParams.get("or")).toBe('(search_name.like."123%",search_ingredient.like."123%")');
    expect(requests[2].searchParams.get("or")).toBe('(search_name.like."%123%",search_ingredient.like."%123%")');
  });

  it("usa o prefixo normalizado e encerra após preencher o limite", async () => {
    const match = product("1", "Ácido alfa");
    const { db, requests } = mockCatalog([match]);
    expect(await searchCatalogProducts(db, "ÁCIDO", 1)).toEqual([match]);
    expect(requests).toHaveLength(1);
    expect(requests[0].searchParams.get("or")).toBe('(search_name.like."acido%",search_ingredient.like."acido%")');
  });

  it("protege curingas e delimitadores do filtro PostgREST", async () => {
    const { db, requests } = mockCatalog([], [], [], []);
    await searchCatalogProducts(db, "A%,_", 2);
    await searchCatalogProducts(db, "A*,B", 2);
    expect(requests[0].searchParams.get("or")).toBe(String.raw`(search_name.like."a\\%,\\_%",search_ingredient.like."a\\%,\\_%")`);
    expect(requests[2].searchParams.get("or")).toBe(String.raw`(search_name.match."^a\\*,b",search_ingredient.match."^a\\*,b")`);
  });
});
