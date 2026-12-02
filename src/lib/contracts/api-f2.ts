/**
 * Contratos da F2 (input → output). Mesmo padrão de api.ts: toda action retorna ActionResult<Output>.
 * Regras de banco em supabase/migrations/20261202000100_f2_operations.sql (ADR-014).
 * Dono: Maestro.
 */
import { z } from "zod";
import { controlledListSchema, productClassSchema, sngpcUnitSchema } from "./enums";
import type { Lot, NfeImport, NfeImportItem, Product, ProductStock, Profile, Sale, SaleItem, StockMovement } from "./entities";
import type { LotRow } from "./api";
import { pageQuerySchema, type Page } from "./result";

const uuid = z.uuid();
const isoDate = z.iso.date();
const money = z.number().nonnegative();
const eanSchema = z.string().regex(/^[0-9]{8,14}$/, "Código de barras inválido");

// =====================================================================
// Sessão / autenticação (T2: proxy + actions; T3: tela de login)
// =====================================================================
export const signInInput = z.object({
  email: z.email("Informe um e-mail válido"),
  password: z.string().min(8, "A senha tem no mínimo 8 caracteres"),
});
export type SignInInput = z.infer<typeof signInInput>;

/** auth.getSession — null quando não há sessão. Perfil inativo = sem sessão útil (FORBIDDEN nas actions). */
export interface SessionInfo {
  user_id: string;
  email: string;
  profile: Pick<Profile, "id" | "full_name" | "role" | "crf_number" | "crf_uf" | "active">;
}
export type GetSessionOutput = SessionInfo | null;

// =====================================================================
// Produtos (cadastro)
// =====================================================================
export const listProductsInput = pageQuerySchema.extend({
  classification: z.array(productClassSchema).optional(),
  active: z.boolean().optional(),
  below_min: z.boolean().optional(),
  manufacturer_id: uuid.optional(),
});
export type ListProductsInput = z.infer<typeof listProductsInput>;
export interface ProductRow extends Pick<
  Product,
  "id" | "ean" | "name" | "active_ingredient" | "presentation" | "classification" | "controlled_list"
  | "sale_price" | "pmc" | "min_stock" | "active"
> {
  manufacturer_name: string | null;
  location: string | null;
  total_balance: number;
  sellable_balance: number;
  next_expiry: string | null;
  below_min: boolean;
}
export type ListProductsOutput = Page<ProductRow>;

/** products.get — detalhe para o Drawer: produto + saldo + lotes com saldo (FEFO). */
export const getProductInput = z.object({ id: uuid });
export interface GetProductOutput {
  product: Product;
  stock: ProductStock;
  lots: LotRow[];
}

const productFields = {
  ean: eanSchema.optional(),
  name: z.string().trim().min(2, "Informe o nome comercial").max(120),
  active_ingredient: z.string().trim().max(200).optional(),
  manufacturer_id: uuid.optional(),
  presentation: z.string().trim().max(120).optional(),
  anvisa_registry: z.string().regex(/^[0-9]{9,13}$/, "Registro ANVISA deve ter de 9 a 13 dígitos").optional(),
  ncm: z.string().regex(/^[0-9]{8}$/, "NCM deve ter 8 dígitos").optional(),
  classification: productClassSchema.default("free"),
  controlled_list: controlledListSchema.optional(),
  cost_price: money.optional(),
  sale_price: money.optional(),
  pmc: money.optional(),
  min_stock: z.number().int().nonnegative().default(0),
  location_aisle: z.string().trim().max(10).optional(),
  location_shelf: z.string().trim().max(10).optional(),
  /** Unidade SNGPC para controlado/antimicrobiano (padrão caixa no banco). ADR-020. */
  sngpc_unit: sngpcUnitSchema.nullable().optional(),
};
const productRules = <T extends z.ZodType<{ classification?: string; controlled_list?: string; sale_price?: number; pmc?: number }>>(s: T) =>
  s
    .refine((v) => (v.classification === "controlled") === !!v.controlled_list, {
      path: ["controlled_list"],
      message: "Controlado exige a lista da Portaria 344/98 (e só controlado tem lista)",
    })
    .refine((v) => v.pmc === undefined || v.sale_price === undefined || v.sale_price <= v.pmc, {
      path: ["sale_price"],
      message: "Preço de venda não pode passar do PMC",
    });

/** products.create — admin, RT, estoquista. Preços no cadastro são livres; ALTERAR preço depois é só admin. */
export const createProductInput = productRules(z.object(productFields));
export type CreateProductInput = z.infer<typeof createProductInput>;

/** products.update — campos de preço só para admin (o banco rejeita com RT_REQUIRED/P0003 → mensagem pt-BR). */
/**
 * PATCH parcial: a regra controlado↔lista só é checada quando `classification` vem no patch
 * (o estado final é garantido pela constraint do banco → VALIDATION). `controlled_list: null` limpa a lista.
 */
export const updateProductInput = z
  .object({ id: uuid, active: z.boolean().optional(), ...productFields })
  .partial()
  .required({ id: true })
  // Zod 4: .partial() preserva .default() — redefinimos sem default para o PATCH não inventar valores
  .extend({
    classification: productClassSchema.optional(),
    controlled_list: controlledListSchema.nullable().optional(),
    min_stock: z.number().int().nonnegative().optional(),
  })
  .refine((v) => v.classification === undefined || (v.classification === "controlled") === !!v.controlled_list, {
    path: ["controlled_list"],
    message: "Controlado exige a lista da Portaria 344/98 (e só controlado tem lista)",
  })
  .refine((v) => v.pmc === undefined || v.sale_price === undefined || v.sale_price <= v.pmc, {
    path: ["sale_price"],
    message: "Preço de venda não pode passar do PMC",
  });
export type UpdateProductInput = z.infer<typeof updateProductInput>;
export type ProductMutationOutput = Product;

/** catalog.listManufacturers / catalog.listSuppliers — para selects (sem paginação; catálogo pequeno). */
export interface Option { id: string; label: string }
export type ListOptionsOutput = Option[];

// =====================================================================
// Entradas — NF-e (upload → rascunho → conferência → confirmação)
// =====================================================================
/** nfe.upload — recebe o XML (texto), faz o parse no servidor, grava rascunho e sugere produtos. */
export const uploadNfeInput = z.object({
  // limite casado com experimental.serverActions.bodySizeLimit = 8mb em next.config.ts (ADR-017)
  xml: z.string().min(100, "Arquivo XML vazio ou inválido").max(3_000_000, "XML grande demais (máx. 3 MB)"),
});
export type UploadNfeInput = z.infer<typeof uploadNfeInput>;

export interface NfeItemSuggestion {
  item: NfeImportItem;
  /** Match por EAN (exato) primeiro; depois por nome normalizado. null = sem sugestão (cadastrar novo). */
  suggested_product: Pick<Product, "id" | "name" | "ean" | "presentation" | "classification"> | null;
  match: "ean" | "name" | null;
}
export interface NfeDraft {
  import: NfeImport;
  supplier: { id: string | null; cnpj: string; legal_name: string; exists: boolean };
  items: NfeItemSuggestion[];
}
export type UploadNfeOutput = NfeDraft;

export const getNfeImportInput = z.object({ id: uuid });
export type GetNfeImportOutput = NfeDraft;

export const nfeNewProductSchema = z.object({
  name: z.string().trim().min(2),
  ean: eanSchema.optional(),
  active_ingredient: z.string().optional(),
  presentation: z.string().optional(),
  ncm: z.string().regex(/^[0-9]{8}$/).optional(),
  anvisa_registry: z.string().regex(/^[0-9]{9,13}$/).optional(),
  classification: productClassSchema.default("free"),
  controlled_list: controlledListSchema.optional(),
  sale_price: money.default(0),
  pmc: money.optional(),
  manufacturer_id: uuid.optional(),
  min_stock: z.number().int().nonnegative().default(0),
});

/** nfe.confirm — conferência concluída: decisão para TODOS os itens. Atômico (rpc confirm_nfe_import). */
export const confirmNfeInput = z.object({
  import_id: uuid,
  items: z
    .array(
      z
        .object({
          item_id: uuid,
          product_id: uuid.optional(),
          new_product: nfeNewProductSchema.optional(),
          lot_number: z.string().trim().min(1, "Informe o lote").max(40),
          expires_on: isoDate,
          manufactured_on: isoDate.optional(),
          /** Corrige o fator sugerido pelo parser (qTrib/qCom). Entrada = quantidade da nota × fator. ADR-018. */
          units_per_package: z.number().int().min(1, "Mínimo 1").max(10_000).optional(),
        })
        .refine((v) => !!v.product_id !== !!v.new_product, {
          message: "Escolha um produto existente OU cadastre um novo",
          path: ["product_id"],
        }),
    )
    .min(1),
});
export type ConfirmNfeInput = z.infer<typeof confirmNfeInput>;
export interface ConfirmNfeOutput {
  import: NfeImport;
  entries: { lot: Lot; movement: StockMovement; lot_created: boolean }[];
  created_product_ids: string[];
}

/** nfe.cancel — descarta o rascunho (status cancelled). */
export const cancelNfeInput = z.object({ id: uuid });

/** nfe.list — histórico de importações. */
export const listNfeInput = pageQuerySchema;
export interface NfeRow extends Pick<NfeImport, "id" | "access_key" | "number" | "series" | "issued_at" | "status" | "total_amount" | "created_at"> {
  supplier_name: string;
  items_count: number;
}
export type ListNfeOutput = Page<NfeRow>;

// =====================================================================
// Balcão (venda simples — sem controlados, antimicrobianos e GLP-1: exigem receita, ADR-018)
// =====================================================================
/** sales.register — T2 planeja FEFO por item e chama rpc register_sale (preço vem do cadastro). */
export const registerSaleInput = z.object({
  items: z
    .array(z.object({ product_id: uuid, quantity: z.number().int().positive().max(999) }))
    .min(1, "Adicione ao menos um item")
    .max(100),
});
export type RegisterSaleInput = z.infer<typeof registerSaleInput>;
export interface RegisterSaleOutput {
  sale: Sale;
  items: SaleItem[];
  movements: StockMovement[];
}

/** sales.cancel — estorna todos os movimentos da venda (mesmo dia) e marca cancelled. */
export const cancelSaleInput = z.object({ sale_id: uuid, reason: z.string().trim().min(3).max(500) });

// =====================================================================
// Inventário
// =====================================================================
export const startInventoryInput = z.object({ description: z.string().trim().min(3, "Descreva o inventário (ex.: Gôndola G01)").max(120) });
export const recordCountInput = z.object({ count_id: uuid, lot_id: uuid, counted: z.number().int().min(0).max(1_000_000) });
export const closeInventoryInput = z.object({ count_id: uuid });
export const getInventoryInput = z.object({ count_id: uuid });
export interface InventoryLine {
  lot_id: string;
  product_id: string;
  product_name: string;
  lot_number: string;
  expires_on: string;
  system_balance: number; // saldo atual
  counted: number | null; // null = ainda não contado
  difference: number | null;
}
export interface InventoryDetail {
  id: string;
  description: string;
  status: "open" | "closed" | "cancelled";
  started_at: string;
  started_by_name: string;
  lines: InventoryLine[];
}
export interface CloseInventoryOutput {
  movements: StockMovement[];
}

// =====================================================================
// Dashboard (DashboardSummary está em api.ts) — implementação: rpc('dashboard_summary')
// =====================================================================

export const ACTIONS_F2 = {
  "auth.signIn": "src/server/actions/auth.ts#signIn",
  "auth.signOut": "src/server/actions/auth.ts#signOut",
  "auth.getSession": "src/server/actions/auth.ts#getSession",
  "products.list": "src/server/actions/products.ts#listProducts",
  "products.get": "src/server/actions/products.ts#getProduct",
  "products.create": "src/server/actions/products.ts#createProduct",
  "products.update": "src/server/actions/products.ts#updateProduct",
  "catalog.listManufacturers": "src/server/actions/catalog.ts#listManufacturers",
  "catalog.listSuppliers": "src/server/actions/catalog.ts#listSuppliers",
  "nfe.upload": "src/server/actions/nfe.ts#uploadNfe",
  "nfe.get": "src/server/actions/nfe.ts#getNfeImport",
  "nfe.confirm": "src/server/actions/nfe.ts#confirmNfe",
  "nfe.cancel": "src/server/actions/nfe.ts#cancelNfe",
  "nfe.list": "src/server/actions/nfe.ts#listNfe",
  "sales.register": "src/server/actions/sales.ts#registerSale",
  "sales.cancel": "src/server/actions/sales.ts#cancelSale",
  "inventory.start": "src/server/actions/inventory.ts#startInventory",
  "inventory.get": "src/server/actions/inventory.ts#getInventory",
  "inventory.recordCount": "src/server/actions/inventory.ts#recordCount",
  "inventory.close": "src/server/actions/inventory.ts#closeInventory",
  "dashboard.getSummary": "src/server/actions/dashboard.ts#getDashboardSummary",
} as const;
