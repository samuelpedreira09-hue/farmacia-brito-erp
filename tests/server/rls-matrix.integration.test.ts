import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { asUser, createTestDb, createUser, type Role } from "../db/harness";

const roles = ["admin", "pharmacist", "clerk", "stock_keeper"] as const;
const admin = ["admin"] as const;
const stock = ["admin", "pharmacist", "stock_keeper"] as const;
const counter = ["admin", "pharmacist", "clerk"] as const;
const exportRoles = ["admin", "pharmacist"] as const;
const denied: readonly Role[] = [];
const prescriptionFields = "(kind,prescriber_name,prescriber_council,prescriber_number,prescriber_uf,patient_name,prescribed_on)";
const prescription = "('common','Prescritor teste','CRM','123','BA','Paciente teste',app_today())";

const matrix = [
  { table: "products", select: roles, insert: stock, update: stock,
    newRow: "(name) values ('Produto novo')", patch: "name = name" },
  { table: "lots", select: roles, insert: stock, update: admin,
    newRow: "(product_id,lot_number,expires_on) select id,'NOVO',app_today()+30 from products",
    patch: "expires_on = expires_on" },
  { table: "stock_movements", select: roles, insert: stock, update: denied,
    newRow: "(product_id,lot_id,type,quantity,reason) select product_id,id,'entry',1,'Matriz RLS' from lots",
    patch: "reason = reason" },
  { table: "sales", select: roles, insert: denied, update: denied,
    newRow: "default values", patch: "total_amount = total_amount where sold_by = auth.uid()" },
  { table: "sale_items", select: roles, insert: denied, update: denied,
    newRow: "(sale_id,product_id,quantity,unit_price) select s.id,p.id,1,1 from sales s cross join products p where s.sold_by = auth.uid()",
    patch: "unit_price = unit_price" },
  { table: "prescriptions", select: counter, insert: denied, update: denied,
    newRow: `${prescriptionFields} values ${prescription}`, patch: "patient_name = patient_name" },
  { table: "dispensations", select: counter, insert: denied, update: denied,
    newRow: "(prescription_id) values ('00000000-0000-4000-8000-000000000001')",
    patch: "status = status" },
  { table: "dispensation_items", select: counter, insert: denied, update: denied,
    newRow: "(dispensation_id,product_id,lot_id,quantity) select d.id,l.product_id,l.id,1 from dispensations d cross join lots l",
    patch: "quantity = quantity" },
  { table: "audit_log", select: admin, insert: denied, update: denied,
    newRow: "(table_name,record_id,action) values ('products','fixture','INSERT')", patch: "table_name = table_name" },
  { table: "settings", select: roles, insert: denied, update: admin,
    newRow: "(id) values (true)", patch: "pharmacy_name = pharmacy_name" },
  { table: "sngpc_exports", select: exportRoles, insert: exportRoles, update: exportRoles,
    newRow: "(kind,period_from,period_to,filename,xml) values ('movement',app_today(),app_today(),'teste','<xml/>')",
    patch: "notes = 'Matriz RLS'" },
  { table: "profiles", select: roles, insert: admin, update: roles,
    newRow: "(id,full_name) values ('00000000-0000-4000-8000-000000000002','Perfil novo')",
    patch: "full_name = full_name where id = auth.uid()" },
  { table: "inventory_counts", select: roles, insert: stock, update: denied,
    newRow: "(description) values ('Contagem nova')", patch: "description = description" },
  { table: "inventory_count_items", select: roles, insert: denied, update: denied,
    newRow: "(count_id,lot_id,product_id,counted) select c.id,l.id,l.product_id,1 from inventory_counts c cross join lots l where c.description = 'Contagem nova'",
    patch: "counted = counted" },
  // A migração 0100 guarda UPDATE em NF-e. A política de INSERT existente ainda se aplica.
  { table: "nfe_imports", select: stock, insert: stock, update: denied,
    newRow: "(access_key,number,series,issued_at,supplier_cnpj,parsed) values (repeat('2',44),'2','1',now(),'11222333000181','{}')",
    patch: "number = number" },
] as const;

let db: PGlite;
const users = new Map<Role, string>();

beforeAll(async () => {
  db = await createTestDb();
  for (const role of roles) users.set(role, await createUser(db, role));
  const manager = users.get("admin")!;
  const { rows: [product] } = await db.query<{ id: string }>("insert into products(name) values ('Produto RLS') returning id");
  await db.query("insert into auth.users(id,email) values ('00000000-0000-4000-8000-000000000002','novo@test.local')");
  await asUser(db, manager, () =>
    db.query("select register_entry($1,'LOTE',app_today()+30,8,'Entrada RLS')", [product.id]),
  );
  // Fixtures de fluxos oficiais são criadas sem sessão. Os testes usam os papéis reais.
  await db.query(`insert into prescriptions(id,kind,prescriber_name,prescriber_council,
    prescriber_number,prescriber_uf,patient_name,prescribed_on,created_by)
    values ('00000000-0000-4000-8000-000000000001','common','Prescritor teste','CRM','123','BA','Paciente teste',app_today(),$1)`, [manager]);
  await db.query("insert into dispensations(prescription_id,created_by) values ('00000000-0000-4000-8000-000000000001',$1)", [manager]);
  await db.query("insert into inventory_counts(description,started_by) values ('Contagem RLS',$1),('Contagem nova',$1)", [manager]);
  await db.query(`insert into nfe_imports(access_key,number,series,issued_at,supplier_cnpj,parsed,created_by)
    values (repeat('1',44),'1','1',now(),'11222333000181','{}',$1)`, [manager]);
  await db.query(`insert into sngpc_exports(kind,period_from,period_to,filename,xml,created_by)
    values ('movement',app_today(),app_today(),'fixture','<xml/>',$1)`, [manager]);
  for (const role of counter) {
    await db.query("insert into sales(sold_by) values ($1)", [users.get(role)!]);
  }
  await db.exec(`
    insert into sale_items(sale_id,product_id,quantity,unit_price)
      select s.id,p.id,1,1 from sales s cross join products p;
    insert into dispensation_items(dispensation_id,product_id,lot_id,quantity)
      select d.id,l.product_id,l.id,1 from dispensations d cross join lots l;
    insert into inventory_count_items(count_id,lot_id,product_id,counted,counted_by)
      select c.id,l.id,l.product_id,8,c.started_by from inventory_counts c cross join lots l where c.description = 'Contagem RLS';
  `);
});

it.each(roles)("só os papéis de estoque podem cancelar uma NF-e em rascunho (%s)", async (role) => {
  await asUser(db, users.get(role)!, async () => {
    expect(await affectsRow("update public.nfe_imports set status = 'cancelled' where status = 'draft' returning 1"))
      .toBe(stock.some((allowed) => allowed === role));
  });
});

afterAll(async () => { await db?.close(); });

async function affectsRow(statement: string) {
  await db.exec("begin");
  try {
    return (await db.query(statement)).rows.length > 0;
  } catch (error) {
    if ((error as { code?: string }).code === "42501") return false;
    throw error;
  } finally {
    await db.exec("rollback");
  }
}

const cases = matrix.flatMap((entry) => roles.map((role) => ({ entry, role, table: entry.table })));
it.each(cases)("$role × $table respeita SELECT, INSERT, UPDATE e DELETE", async ({ entry, role }) => {
  const { table, newRow, patch } = entry;
  await asUser(db, users.get(role)!, async () => {
    expect(await affectsRow(`select 1 from public.${table}`), "SELECT").toBe(entry.select.some((allowed) => allowed === role));
    expect(await affectsRow(`insert into public.${table} ${newRow} returning 1`), "INSERT").toBe(entry.insert.some((allowed) => allowed === role));
    expect(await affectsRow(`update public.${table} set ${patch} returning 1`), "UPDATE").toBe(entry.update.some((allowed) => allowed === role));
    expect(await affectsRow(`delete from public.${table} returning 1`), "DELETE").toBe(false);
  });
});

it("as tabelas da matriz têm RLS ativo e anon não tem privilégios de acesso", async () => {
  for (const { table } of matrix) {
    const { rows: [result] } = await db.query<{ rls: boolean; anon: boolean }>(
      `select relrowsecurity as rls, has_table_privilege('anon', oid, 'SELECT,INSERT,UPDATE,DELETE') as anon
         from pg_class where oid = $1::regclass`,
      [`public.${table}`],
    );
    expect(result, table).toEqual({ rls: true, anon: false });
  }
});
