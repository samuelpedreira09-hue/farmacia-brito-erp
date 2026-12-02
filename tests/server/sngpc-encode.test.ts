import { unzipSync } from "fflate";
import { expect, it } from "vitest";
import { encodeLatin1, zipSngpc } from "@/server/sngpc/encode";

it("codifica acentos em ISO-8859-1 e inclui somente o XML no ZIP", () => {
  const xml = "<nome>João Conceição</nome>";
  const files = unzipSync(zipSngpc("movimento", xml));
  expect(Object.keys(files)).toEqual(["movimento.xml"]);
  expect(Buffer.from(files["movimento.xml"]).toString("latin1")).toBe(xml);
  expect([...encodeLatin1("ã")]).toEqual([0xe3]);
});

it("recusa caracteres fora do ISO-8859-1 e controles inválidos em XML", () => {
  expect(() => encodeLatin1("João 🙂")).toThrow(/U\+1F642.*ISO-8859-1/);
  expect(() => encodeLatin1("João\u0001")).toThrow(/XML.*U\+0001/);
});
