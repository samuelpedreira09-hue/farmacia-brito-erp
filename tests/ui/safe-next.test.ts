import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/ui/safe-next";

describe("safeNext (destino pós-login)", () => {
  it.each([
    ["/estoque/lotes?status=expired", "/estoque/lotes?status=expired"],
    ["/", "/"],
    ["/alertas#topo", "/alertas#topo"],
  ])("aceita caminho interno %s", (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    "",
    "//evil.com",
    "//evil.com/estoque",
    "/\\evil.com",
    "https://evil.com",
    "javascript:alert(1)",
    "estoque",
    "/login",
    "/login?next=/x",
    "/estoque\n/x",
  ])("recusa %j e volta para /", (input) => {
    expect(safeNext(input)).toBe("/");
  });
});
