import { zipSync } from "fflate";
import { SngpcValidationError } from "./xml";

export function encodeLatin1(xml: string): Uint8Array {
  const bytes = new Uint8Array(xml.length);
  for (let offset = 0; offset < xml.length; offset++) {
    const code = xml.codePointAt(offset)!;
    if (code > 0xff) {
      throw new SngpcValidationError(`O XML contém o caractere ${codeLabel(code)}, incompatível com ISO-8859-1. Corrija o cadastro antes de exportar.`);
    }
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
      throw new SngpcValidationError(`O XML contém um caractere de controle inválido (${codeLabel(code)}). Corrija o cadastro antes de exportar.`);
    }
    bytes[offset] = code;
  }
  return bytes;
}

function codeLabel(code: number) {
  return `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
}

export function zipSngpc(filename: string, xml: string): Uint8Array {
  const base = filename.replace(/\.xml$/i, "");
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(base)) {
    throw new SngpcValidationError("O nome do arquivo SNGPC é inválido.");
  }
  return zipSync({ [`${base}.xml`]: encodeLatin1(xml) }, { mtime: new Date(1980, 0, 2) });
}
