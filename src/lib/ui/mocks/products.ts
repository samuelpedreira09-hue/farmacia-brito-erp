import {
  fail,
  ok,
  searchProductsInput,
  todayInAppTz,
  daysUntil,
  getExpiryStatus,
  type ActionResult,
  type LotRow,
  type ProductSearchHit,
  type SearchProductsOutput,
} from "@/lib/contracts";

function addDaysIso(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export const MOCK_PRODUCTS: ProductSearchHit[] = [
  {
    id: "10000000-0000-4000-8000-000000000001",
    ean: "7891058000110",
    name: "Dipirona Monoidratada 500mg",
    active_ingredient: "Dipirona sódica",
    presentation: "Caixa com 20 comprimidos",
    classification: "free",
    sellable_balance: 142,
    sale_price: 12.9,
  },
  {
    id: "10000000-0000-4000-8000-000000000002",
    ean: "7896004712345",
    name: "Amoxicilina 500mg",
    active_ingredient: "Amoxicilina tri-hidratada",
    presentation: "Caixa com 21 cápsulas",
    classification: "antimicrobial",
    sellable_balance: 38,
    sale_price: 34.5,
  },
  {
    id: "10000000-0000-4000-8000-000000000003",
    ean: "7896226500126",
    name: "Rivotril 2mg",
    active_ingredient: "Clonazepam",
    presentation: "Caixa com 30 comprimidos",
    classification: "controlled",
    sellable_balance: 19,
    sale_price: 28.4,
  },
  {
    id: "10000000-0000-4000-8000-000000000004",
    ean: "7897705201237",
    name: "Ozempic 1mg/dose",
    active_ingredient: "Semaglutida",
    presentation: "Sistema de aplicação 3mL",
    classification: "glp1",
    sellable_balance: 6,
    sale_price: 989.9,
  },
  {
    id: "10000000-0000-4000-8000-000000000005",
    ean: "7896714200453",
    name: "Losartana Potássica 50mg",
    active_ingredient: "Losartana potássica",
    presentation: "Caixa com 30 comprimidos",
    classification: "red_label",
    sellable_balance: 84,
    sale_price: 16.75,
  },
  {
    id: "10000000-0000-4000-8000-000000000006",
    ean: "7896112100782",
    name: "Azitromicina 500mg",
    active_ingredient: "Azitromicina di-hidratada",
    presentation: "Caixa com 5 comprimidos",
    classification: "antimicrobial",
    sellable_balance: 27,
    sale_price: 29.9,
  },
  {
    id: "10000000-0000-4000-8000-000000000007",
    ean: "7891234567895",
    name: "Omeprazol 20mg",
    active_ingredient: "Omeprazol",
    presentation: "Frasco com 28 cápsulas",
    classification: "red_label",
    sellable_balance: 64,
    sale_price: 22.5,
  },
  {
    id: "10000000-0000-4000-8000-000000000008",
    ean: "7896006200338",
    name: "Frontal 0,5mg",
    active_ingredient: "Alprazolam",
    presentation: "Caixa com 30 comprimidos",
    classification: "controlled",
    sellable_balance: 11,
    sale_price: 46.8,
  },
];

/** Mesma normalização da busca no banco (ADR-011): minúsculas e sem acentos. */
function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

const byName = (a: ProductSearchHit, b: ProductSearchHit) => a.name.localeCompare(b.name, "pt-BR");

/**
 * Mock de `products.search` com o mesmo contrato da action real:
 * recebe `{ q, limit }`, valida com `searchProductsInput` (q vazio → VALIDATION) e
 * ranqueia como o ADR-011: EAN exato (só quando q tem apenas dígitos) > prefixo > contém,
 * desempate por nome. EAN parcial NÃO encontra produto.
 */
export async function mockSearchProducts(
  input: unknown,
): Promise<ActionResult<SearchProductsOutput>> {
  const parsed = searchProductsInput.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", "Digite ao menos 1 caractere para buscar produtos.", {
      q: parsed.error.issues.map((issue) => issue.message),
    });
  }
  const { q: rawQ, limit } = parsed.data;
  const q = normalizeText(rawQ);

  const exactEan: ProductSearchHit[] = [];
  const prefixMatches: ProductSearchHit[] = [];
  const containsMatches: ProductSearchHit[] = [];
  const isDigitsOnly = /^\d+$/.test(q);

  for (const product of MOCK_PRODUCTS) {
    const name = normalizeText(product.name);
    const ingredient = normalizeText(product.active_ingredient ?? "");

    if (isDigitsOnly && product.ean === q) {
      exactEan.push(product);
    } else if (name.startsWith(q) || ingredient.startsWith(q)) {
      prefixMatches.push(product);
    } else if (name.includes(q) || ingredient.includes(q)) {
      containsMatches.push(product);
    }
  }

  return ok(
    [...exactEan.sort(byName), ...prefixMatches.sort(byName), ...containsMatches.sort(byName)].slice(
      0,
      limit,
    ),
  );
}

export function buildMockLots(today: string = todayInAppTz()): LotRow[] {
  const specs: Array<{
    lotId: string;
    product: ProductSearchHit;
    lotNumber: string;
    deltaDays: number;
    balance: number;
    location: string;
  }> = [
    {
      lotId: "20000000-0000-4000-8000-000000000001",
      product: MOCK_PRODUCTS[0]!,
      lotNumber: "LOT-2401A",
      deltaDays: -4,
      balance: 12,
      location: "G01 · P2",
    },
    {
      lotId: "20000000-0000-4000-8000-000000000002",
      product: MOCK_PRODUCTS[1]!,
      lotNumber: "AMX-2508",
      deltaDays: 0,
      balance: 8,
      location: "G03 · P1",
    },
    {
      lotId: "20000000-0000-4000-8000-000000000003",
      product: MOCK_PRODUCTS[2]!,
      lotNumber: "RIV-9910",
      deltaDays: 14,
      balance: 19,
      location: "Cofre B1",
    },
    {
      lotId: "20000000-0000-4000-8000-000000000004",
      product: MOCK_PRODUCTS[3]!,
      lotNumber: "OZM-4402",
      deltaDays: 45,
      balance: 6,
      location: "Geladeira 01",
    },
    {
      lotId: "20000000-0000-4000-8000-000000000005",
      product: MOCK_PRODUCTS[4]!,
      lotNumber: "LOS-1120",
      deltaDays: 180,
      balance: 84,
      location: "G02 · P4",
    },
    {
      lotId: "20000000-0000-4000-8000-000000000006",
      product: MOCK_PRODUCTS[5]!,
      lotNumber: "AZI-7781",
      deltaDays: 24,
      balance: 27,
      location: "G03 · P2",
    },
    {
      lotId: "20000000-0000-4000-8000-000000000007",
      product: MOCK_PRODUCTS[6]!,
      lotNumber: "OME-3319",
      deltaDays: 72,
      balance: 64,
      location: "G05 · P1",
    },
    {
      lotId: "20000000-0000-4000-8000-000000000008",
      product: MOCK_PRODUCTS[7]!,
      lotNumber: "FRT-8812",
      deltaDays: 290,
      balance: 11,
      location: "Cofre B1",
    },
    {
      lotId: "20000000-0000-4000-8000-000000000009",
      product: MOCK_PRODUCTS[0]!,
      lotNumber: "LOT-2507C",
      deltaDays: 410,
      balance: 96,
      location: "G01 · P2",
    },
    {
      lotId: "20000000-0000-4000-8000-000000000010",
      product: MOCK_PRODUCTS[1]!,
      lotNumber: "AMX-2611",
      deltaDays: 118,
      balance: 30,
      location: "G03 · P1",
    },
    {
      lotId: "20000000-0000-4000-8000-000000000011",
      product: MOCK_PRODUCTS[6]!,
      lotNumber: "OME-4120",
      deltaDays: 7,
      balance: 18,
      location: "G05 · P1",
    },
    {
      lotId: "20000000-0000-4000-8000-000000000012",
      product: MOCK_PRODUCTS[4]!,
      lotNumber: "LOS-0904",
      deltaDays: -12,
      balance: 5,
      location: "G02 · P4",
    },
  ];

  return specs.map((item) => {
    const expiresOn = addDaysIso(today, item.deltaDays);
    return {
      lot_id: item.lotId,
      product_id: item.product.id,
      lot_number: item.lotNumber,
      expires_on: expiresOn,
      balance: item.balance,
      expiry_status: getExpiryStatus(expiresOn, today),
      product_name: item.product.name,
      product_ean: item.product.ean,
      classification: item.product.classification,
      days_to_expiry: daysUntil(expiresOn, today),
      location: item.location,
    };
  });
}
