import { XMLParser, XMLValidator } from "fast-xml-parser";
import { z } from "zod";
import type { NfeImportItem } from "@/lib/contracts";

const invalid = "Arquivo não é uma NF-e válida";
const text = z.string().trim().min(1);
const date = z.iso.date();
const decimal = z.string().regex(/^\d+(?:\.\d+)?$/).transform(Number).pipe(z.number().nonnegative());
const quantity = decimal.pipe(z.number().int().positive().max(2_147_483_647));
type ParsedItem = Omit<NfeImportItem, "id" | "nfe_import_id" | "item_number" | "matched_product_id"> & {
  original_item_number: string;
};

const anvisa = z.string().regex(/^\d{9,13}$/);
const gtin = z.string().regex(/^(?:\d{8}|\d{12,14})$/);

const emitterSchema = z.object({
  CNPJ: z.string().regex(/^\d{14}$/), xNome: text, xFant: text.optional(), IE: text.optional(),
  email: text.optional(),
  enderEmit: z.object({
    xLgr: text.optional(), nro: text.optional(), xBairro: text.optional(), xMun: text.optional(),
    UF: text.optional(), CEP: text.optional(), fone: text.optional(),
  }).optional(),
});

const traceSchema = z.object({
  nLote: text.max(40), qLote: quantity, dFab: date.optional(), dVal: date,
}).refine((lot) => lot.dFab === undefined || lot.dFab <= lot.dVal);

const itemSchema = z.object({
  "@_nItem": z.string().regex(/^\d+$/),
  prod: z.object({
    cProd: text, xProd: text, cEAN: z.string().optional(), cEANTrib: z.string().optional(),
    NCM: text.optional(), qCom: quantity, vUnCom: decimal,
    med: z.object({ cProdANVISA: text.optional(), vPMC: decimal.optional() }).optional(),
    rastro: z.preprocess(asArray, z.array(traceSchema)),
  }),
});

const headerSchema = z.object({
  "@_Id": z.string().regex(/^NFe\d{44}$/),
  "@_versao": z.literal("4.00"),
  ide: z.object({
    mod: z.literal("55"), nNF: z.string().regex(/^\d+$/), serie: z.string().regex(/^\d+$/),
    dhEmi: z.iso.datetime({ offset: true }),
  }),
  emit: emitterSchema,
  total: z.object({ ICMSTot: z.object({ vNF: decimal }) }),
  det: z.unknown(),
});

const documentSchema = z.object({
  NFe: z.object({ infNFe: z.unknown() }).optional(),
  nfeProc: z.object({ NFe: z.object({ infNFe: z.unknown() }) }).optional(),
});

const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false, removeNSPrefix: true });

function asArray(value: unknown): unknown[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function validate<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw new NfeParseError(invalid);
  return result.data;
}

function decode(xml: string): unknown {
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new NfeParseError(invalid);
  }
  try {
    return parser.parse(xml);
  } catch {
    throw new NfeParseError(invalid);
  }
}

export class NfeParseError extends Error {}

export function parseNfe(xml: string) {
  const document = validate(documentSchema, decode(xml));
  const note = validate(headerSchema, document.nfeProc?.NFe.infNFe ?? document.NFe?.infNFe);
  const det = asArray(note.det);
  if (det.length === 0) throw new NfeParseError("NF-e sem itens");

  const items = det.flatMap<ParsedItem>((raw) => {
    const { prod, "@_nItem": original_item_number } = validate(itemSchema, raw);
    const common = {
      original_item_number,
      supplier_code: prod.cProd,
      description: prod.xProd,
      ean: gtin.safeParse(prod.cEAN).data ?? gtin.safeParse(prod.cEANTrib).data ?? null,
      ncm: prod.NCM ?? null,
      unit_cost: prod.vUnCom,
      anvisa_registry: anvisa.safeParse(prod.med?.cProdANVISA).data ?? null,
      pmc: prod.med?.vPMC ?? null,
    };
    if (prod.rastro.length === 0) {
      return [{ ...common, quantity: prod.qCom, lot_number: null, manufactured_on: null, expires_on: null }];
    }
    return prod.rastro.map((lot) => ({
      ...common, quantity: lot.qLote, lot_number: lot.nLote,
      manufactured_on: lot.dFab ?? null, expires_on: lot.dVal,
    }));
  });

  const emit = note.emit;
  const address = emit.enderEmit;
  return {
    header: {
      access_key: note["@_Id"].slice(3),
      number: note.ide.nNF,
      series: note.ide.serie,
      issued_at: note.ide.dhEmi,
      supplier_cnpj: emit.CNPJ,
      total_amount: note.total.ICMSTot.vNF,
      parsed: {
        original_item_numbers: items.map((item) => item.original_item_number),
        emit: {
          cnpj: emit.CNPJ, legal_name: emit.xNome, trade_name: emit.xFant ?? null,
          state_registration: emit.IE ?? null, phone: address?.fone ?? null, email: emit.email ?? null,
          address: address ? {
            logradouro: address.xLgr, numero: address.nro, bairro: address.xBairro,
            cidade: address.xMun, uf: address.UF, cep: address.CEP,
          } : null,
        },
      },
    },
    items: items.map(({ original_item_number, ...item }, index) => ({
      ...item, original_item_number, item_number: index + 1,
    })),
  };
}
