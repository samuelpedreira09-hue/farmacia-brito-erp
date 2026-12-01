/**
 * Carrega o seed de desenvolvimento (supabase/seed/10_catalog.sql e 20_lots.sql) no projeto Supabase REAL,
 * via API, autenticado como a estoquista de desenvolvimento (RLS e triggers valem).
 * Os dados são gerados rodando os seeds num PGlite local e depois enviados.
 *
 * Uso (só ambiente de desenvolvimento):
 *   SEED_EMAIL=estoque@farmaciabrito.dev SEED_PASSWORD=... pnpm exec tsx scripts/seed-remote.mts
 * Idempotente o bastante para rodar uma vez: aborta se já houver produtos no projeto.
 * Dono: Maestro.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createTestDb } from "../tests/db/harness.ts";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const email = process.env.SEED_EMAIL;
const password = process.env.SEED_PASSWORD;
if (!url || !key || !email || !password) throw new Error("Defina NEXT_PUBLIC_SUPABASE_URL/PUBLISHABLE_KEY e SEED_EMAIL/SEED_PASSWORD.");

const local = await createTestDb();
for (const f of ["00_users.sql", "10_catalog.sql", "20_lots.sql"]) {
  await local.exec(readFileSync(join(process.cwd(), "supabase", "seed", f), "utf8"));
}

const sb = createClient(url, key, { auth: { persistSession: false } });
const { error: authError } = await sb.auth.signInWithPassword({ email, password });
if (authError) throw authError;

const { count } = await sb.from("products").select("id", { count: "exact", head: true });
if ((count ?? 0) > 0) {
  console.log(`Projeto já tem ${count} produtos — nada a fazer.`);
  process.exit(0);
}

const rows = async <T,>(sql: string) => (await local.query<T>(sql)).rows;
const check = <T,>(r: { data: T; error: unknown }) => {
  if (r.error) throw r.error;
  return r.data;
};

const manufacturers = await rows<{ name: string; cnpj: string | null }>("select name, cnpj from manufacturers");
const mIds = check(await sb.from("manufacturers").insert(manufacturers).select("id, name")) as { id: string; name: string }[];
const mByName = new Map(mIds.map((m) => [m.name, m.id]));

const suppliers = await rows<Record<string, unknown>>(
  "select cnpj, legal_name, trade_name, state_registration, phone, email, address from suppliers",
);
const sIds = check(await sb.from("suppliers").insert(suppliers).select("id, cnpj")) as { id: string; cnpj: string }[];
const sByCnpj = new Map(sIds.map((s) => [s.cnpj, s.id]));

const products = await rows<Record<string, unknown> & { manufacturer_name: string | null }>(`
  select p.ean, p.name, p.active_ingredient, m.name as manufacturer_name, p.presentation, p.anvisa_registry, p.ncm,
         p.classification, p.controlled_list, p.cost_price::float8 as cost_price, p.sale_price::float8 as sale_price,
         p.pmc::float8 as pmc, p.min_stock, p.location_aisle, p.location_shelf
  from products p left join manufacturers m on m.id = p.manufacturer_id`);
const pIds = check(
  await sb
    .from("products")
    .insert(products.map(({ manufacturer_name, ...p }) => ({ ...p, manufacturer_id: manufacturer_name ? mByName.get(manufacturer_name) : null })))
    .select("id, ean"),
) as { id: string; ean: string }[];
const pByEan = new Map(pIds.map((p) => [p.ean, p.id]));

// Lotes: validade relativa a hoje preservada (o seed usa current_date)
const lots = await rows<{
  ean: string; lot_number: string; expires_on: string; manufactured_on: string | null;
  qty: number; unit_cost: number | null; supplier_cnpj: string | null; invoice_number: string | null;
}>(`
  select p.ean, l.lot_number, l.expires_on::text, l.manufactured_on::text, b.balance as qty,
         l.unit_cost::float8 as unit_cost, s.cnpj as supplier_cnpj, l.invoice_number
  from lots l join products p on p.id = l.product_id
  join lot_balances b on b.lot_id = l.id
  left join suppliers s on s.id = l.supplier_id`);

let ok = 0;
for (const l of lots) {
  check(
    await sb.rpc("register_entry", {
      p_product_id: pByEan.get(l.ean)!,
      p_lot_number: l.lot_number,
      p_expires_on: l.expires_on,
      p_quantity: l.qty,
      p_reason: "Carga inicial (seed)",
      p_manufactured_on: l.manufactured_on,
      p_unit_cost: l.unit_cost,
      p_supplier_id: l.supplier_cnpj ? sByCnpj.get(l.supplier_cnpj) : null,
      p_invoice_number: l.invoice_number,
    }),
  );
  ok++;
}
console.log(`Seed remoto: ${mIds.length} laboratórios, ${sIds.length} fornecedores, ${pIds.length} produtos, ${ok} lotes.`);
await local.close();
