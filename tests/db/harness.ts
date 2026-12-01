/**
 * Harness de banco para testes: aplica as migrações reais em um Postgres embutido (PGlite)
 * com um stub mínimo do Supabase (schema auth, auth.uid(), roles anon/authenticated).
 * Dono: Maestro. T2 pode importar este harness em /tests/server.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const MIGRATIONS_DIR = join(process.cwd(), "supabase", "migrations");

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
`;

export type Role = "admin" | "pharmacist" | "clerk" | "stock_keeper";

export async function createTestDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
  }
  return db;
}

/** Cria usuário em auth.users + profiles (como superusuário). */
export async function createUser(db: PGlite, role: Role, name: string = role): Promise<string> {
  const id = crypto.randomUUID();
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${name}@test.local`]);
  await db.query(
    "insert into public.profiles (id, full_name, role, crf_number, crf_uf) values ($1, $2, $3, $4, $5)",
    [id, name, role, role === "pharmacist" ? "12345" : null, role === "pharmacist" ? "BA" : null],
  );
  return id;
}

/** Executa fn como usuário autenticado (RLS ativo). */
export async function asUser<T>(db: PGlite, userId: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}
