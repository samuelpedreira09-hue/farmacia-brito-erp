import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/ui/safe-next";

describe("safeNext (destino pós-login)", () => {
  it.each([
    ["/estoque/lotes?status=expired", "/estoque/lotes?status=expired"],
    ["/", "/"],
    ["/alertas#topo", "/alertas#topo"],
    ["/estoque/./produtos", "/estoque/produtos"],
    ["/estoque/x/../lotes", "/estoque/lotes"],
    ["/loginho", "/loginho"],
  ])("aceita caminho interno %s → %s", (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    "",
    "//evil.com",
    "//evil.com/estoque",
    "/\\evil.com",
    "/%2F%2Fevil.com",
    "/%5Cevil.com",
    "/estoque\\..\\..\\evil.com",
    "https://evil.com",
    "javascript:alert(1)",
    "estoque",
    "/login",
    "/login/",
    "/login?next=/x",
    "/login#a",
    "/./login",
    "/estoque/../login",
    "/LOGIN",
    "/%6Cogin",
    "/estoque\n/x",
    "/\t/evil.com",
  ])("recusa %j e volta para /", (input) => {
    expect(safeNext(input)).toBe("/");
  });
});
