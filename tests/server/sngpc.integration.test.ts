import type { PGlite } from "@electric-sql/pglite";
import { createClient } from "@supabase/supabase-js";
import { unzipSync } from "fflate";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { Database } from "@/lib/contracts";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  generateSngpcInventory, generateSngpcMovement, getSngpcSettings, getSngpcXml, listSngpcExports, updateSngpcSettings, updateSngpcStatus,
} from "@/server/actions/sngpc";
import { registerEntry } from "@/server/actions/stock";
import { asUser, createTestDb, createUser } from "../db/harness";

vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));

let db: PGlite;
let rt: string;
let clerk: string;
let today: string;
let yesterday: string;

async function one<T>(sql: string, args: unknown[] = []) {
  return (await db.query<T>(sql, args)).rows[0];
}

beforeAll(async () => {
  db = await createTestDb();
  rt = await createUser(db, "pharmacist");
  clerk = await createUser(db, "clerk");
  ({ today, yesterday } = await one<{ today: string; yesterday: string }>(
    "select app_today()::text as today, (app_today() - 1)::text as yesterday",
  ));
  await db.query("update settings set pharmacy_cnpj = '00123456000102', sngpc_transmitter_cpf = '01234567890'");
  const product = await one<{ id: string }>(
    "insert into products (name,classification,controlled_list,anvisa_registry,sale_price) values ('Controlado','controlled','B1','1000000000001',10) returning id",
  );
  const glp = await one<{ id: string }>("insert into products (name,classification) values ('GLP','glp1') returning id");
  const lot = await asUser(db, rt, async () => {
    const result = await one<{ id: string }>(
      "insert into lots (product_id,lot_number,expires_on) values ($1,'L1',app_today()+30) returning id", [product.id],
    );
    await db.query(
      `insert into stock_movements (product_id,lot_id,type,quantity,reason,occurred_at)
       values ($1,$2,'entry',8,'Entrada teste',($3::date::timestamp at time zone 'America/Bahia'))`,
      [product.id, result.id, yesterday],
    );
    await db.query("select register_movements($1::jsonb)", [
      JSON.stringify([{ product_id: product.id, lot_id: result.id, type: "loss", quantity: -3, reason: "Avaria teste", loss_reason_code: 2 }]),
    ]);
    await db.query("select register_entry($1,'L2',app_today()+30,5,'Entrada GLP')", [glp.id]);
    return result;
  });
  const { result } = await asUser(db, clerk, () => one<{ result: { dispensation: { id: string } } }>(
    "select create_dispensation($1::jsonb,$2::jsonb) as result",
    [JSON.stringify({
      kind: "notification_b", notification_number: "123456", prescribed_on: today,
      prescriber_name: "João Souza", prescriber_number: "123", prescriber_council: "CRM", prescriber_uf: "BA",
      patient_name: "Paciente de teste", patient_document: "52998224725",
      buyer_name: "Comprador de teste", buyer_document: "321", buyer_document_type: "rg",
      buyer_document_issuer: "SSP", buyer_document_uf: "BA",
    }), JSON.stringify([{ product_id: product.id, quantity: 2, allocations: [{ lot_id: lot.id, quantity: 2 }] }])],
  ));
  await asUser(db, rt, () => db.query("select finalize_dispensation($1)", [result.dispensation.id]));
});

afterAll(async () => { await db?.close(); });

const eq = (params: URLSearchParams, name: string) => params.get(name)?.slice(3);
const exportColumns = "id,kind,period_from,period_to,status,filename,movements,notes,created_at";
const sqlExportColumns = exportColumns.replace("period_from,period_to", "period_from::text,period_to::text");

function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });
}

function useClient(user: string) {
  let pending = Promise.resolve();
  const fetch = vi.fn<typeof globalThis.fetch>((input, init) => {
    const url = new URL(String(input));
    const params = url.searchParams;
    const method = init?.method;
    const request = pending.then(() => asUser(db, user, async () => {
      switch (url.pathname) {
        case "/rest/v1/rpc/current_app_role":
          return json((await one<{ role: string }>("select current_app_role() as role")).role);
        case "/rest/v1/rpc/register_entry": {
          const payload = JSON.parse(String(init?.body));
          expect(payload.p_invoice_date).toBe(yesterday);
          const row = await one<{ result: unknown }>(
            `select register_entry(p_invoice_date => $1::date, p_product_id => $2::uuid,
              p_lot_number => $3, p_expires_on => app_today()+30, p_quantity => $4,
              p_reason => $5, p_supplier_id => $6::uuid, p_invoice_number => $7) as result`,
            [payload.p_invoice_date, payload.p_product_id, payload.p_lot_number, payload.p_quantity,
              payload.p_reason, payload.p_supplier_id, payload.p_invoice_number],
          );
          return json(row.result);
        }
        case "/rest/v1/settings":
          if (method === "PATCH") {
            const { sngpc_document_codes } = JSON.parse(String(init?.body));
            return json(await one(
              "update settings set sngpc_document_codes = $1::jsonb where id returning pharmacy_cnpj,sngpc_transmitter_cpf,sngpc_document_codes",
              [JSON.stringify(sngpc_document_codes)],
            ));
          }
          return json(await one("select pharmacy_cnpj,sngpc_transmitter_cpf,sngpc_document_codes from settings where id"));
        case "/rest/v1/v_sngpc_movements": {
          if (params.get("select") === "buyer_document_type") {
            expect(params.get("classification")).toBe("eq.controlled");
            expect(params.get("type")).toBe("eq.sale");
            const { rows } = await db.query(
              `select buyer_document_type from v_sngpc_movements where classification='controlled' and type='sale'
                and reverses_movement_id is null and buyer_document_type is not null order by movement_id limit $1 offset $2`,
              [params.get("limit"), params.get("offset")],
            );
            return json(rows);
          }
          const { rows } = await db.query<{ movement: unknown }>(
            "select to_jsonb(m) as movement from v_sngpc_movements m where occurred_on between $1 and $2 order by movement_id limit $3 offset $4",
            [params.get("occurred_on")?.slice(4), params.getAll("occurred_on")[1]?.slice(4), params.get("limit"), params.get("offset")],
          );
          return json(rows.map(({ movement }) => movement));
        }
        case "/rest/v1/stock_movements": {
          if (method === "HEAD") {
            expect(params.get("products.classification")).toBe("eq.glp1");
            const { count } = await one<{ count: number }>(
              `select count(*)::int from stock_movements m join products p on p.id=m.product_id
               where p.classification='glp1' and m.occurred_at between $1 and $2`,
              [params.get("occurred_at")?.slice(4), params.getAll("occurred_at")[1]?.slice(4)],
            );
            return new Response(null, { headers: { "content-range": `*/${count}` } });
          }
          expect(params.get("products.classification")).toBe("in.(controlled,antimicrobial)");
          const { rows } = await db.query(
            `select m.lot_id,m.product_id,m.quantity,jsonb_build_object('lot_number',l.lot_number) as lots,
               jsonb_build_object('name',p.name,'classification',p.classification,'anvisa_registry',p.anvisa_registry,'sngpc_unit',p.sngpc_unit) as products
             from stock_movements m join products p on p.id=m.product_id join lots l on l.id=m.lot_id
             where p.classification in ('controlled','antimicrobial') and m.occurred_at <= $1 order by m.id limit $2 offset $3`,
            [params.get("occurred_at")?.slice(4), params.get("limit"), params.get("offset")],
          );
          return json(rows);
        }
        case "/rest/v1/sngpc_exports": {
          if (method === "POST") {
            const { kind, period_from, period_to, filename, xml, movements, ...rest } = JSON.parse(String(init?.body));
            expect(rest).toEqual({});
            return json(await one(
              `insert into sngpc_exports (kind,period_from,period_to,filename,xml,movements) values ($1,$2,$3,$4,$5,$6) returning ${sqlExportColumns}`,
              [kind, period_from, period_to, filename, xml, movements],
            ), 201);
          }
          if (method === "PATCH") {
            const { status, notes } = JSON.parse(String(init?.body));
            const { rows } = await db.query(
              `update sngpc_exports set status=$1,notes=coalesce($2,notes) where id=$3 and status=$4 returning ${sqlExportColumns}`,
              [status, notes ?? null, eq(params, "id"), eq(params, "status")],
            );
            return json(rows);
          }
          const id = eq(params, "id");
          if (id) {
            const columns = params.get("select") === "filename,xml" ? "filename,xml" : sqlExportColumns;
            const { rows } = await db.query(`select ${columns} from sngpc_exports where id=$1`, [id]);
            return json(rows);
          }
          expect(params.get("select")).toBe(exportColumns);
          const { rows } = await db.query(`select ${sqlExportColumns} from sngpc_exports where kind=$1 order by created_at desc,id desc`, [eq(params, "kind")]);
          return json(rows, 200, { "content-range": `0-${rows.length - 1}/${rows.length}` });
        }
        default:
          throw new Error(`Requisição inesperada: ${url.pathname}`);
      }
    }));
    pending = request.then(() => undefined, () => undefined);
    return request;
  });
  const client = createClient<Database>("https://supabase.example.test", "test-key", {
    global: { fetch }, auth: { persistSession: false, autoRefreshToken: false },
  });
  vi.spyOn(client.auth, "getUser").mockResolvedValue({ data: { user: { id: user } }, error: null } as never);
  vi.mocked(createSupabaseServerClient).mockResolvedValue(client);
  return fetch;
}

it("gera e grava a movimentação, e recompõe o ZIP a partir do XML guardado", async () => {
  await db.query("update settings set sngpc_document_codes = '{\"rg\":\"2\"}'");
  useClient(rt);
  const result = await generateSngpcMovement({ from: today, to: today });
  if (!result.ok) throw new Error(result.error.message);
  const { export: record, xml, warnings, zip_base64 } = result.data;
  expect(record).toMatchObject({ kind: "movement", status: "generated", movements: 2, period_from: today, period_to: today });
  expect(xml).toContain("<nomePrescritor>João Souza</nomePrescritor>");
  expect(xml).toContain("<motivoPerdaMedicamento>2</motivoPerdaMedicamento>");
  expect(warnings).toEqual([expect.stringContaining("GLP-1")]);
  const files = unzipSync(Buffer.from(zip_base64, "base64"));
  expect(Buffer.from(files[`${record.filename}.xml`]).toString("latin1")).toBe(xml);
  expect(await getSngpcXml({ id: record.id })).toEqual({ ok: true, data: { filename: record.filename, xml, zip_base64 } });
  expect(await listSngpcExports({ kind: "movement" })).toMatchObject({ ok: true, data: { total: 1, rows: [record] } });
  expect(await updateSngpcStatus({ id: record.id, status: "accepted" })).toMatchObject({ ok: false, error: { code: "BUSINESS_RULE" } });
  expect(await updateSngpcStatus({ id: record.id, status: "sent", notes: "Enviado pelo RT" })).toMatchObject({
    ok: true, data: { status: "sent", notes: "Enviado pelo RT" },
  });
  expect(await updateSngpcStatus({ id: record.id, status: "accepted" })).toMatchObject({
    ok: true, data: { status: "accepted", notes: "Enviado pelo RT" },
  });
});

it("reconstrói o saldo na data do inventário, antes da perda e da dispensação", async () => {
  useClient(rt);
  const result = await generateSngpcInventory({ date: yesterday });
  if (!result.ok) throw new Error(result.error.message);
  expect(result.data.export).toMatchObject({ kind: "inventory", period_from: yesterday, period_to: yesterday, movements: 1 });
  expect(result.data.xml).toContain("<quantidadeMedicamento>8</quantidadeMedicamento>");
});

it("bloqueia geração sem mapeamento de RG e não grava uma exportação", async () => {
  await db.query("update settings set sngpc_document_codes = '{}'");
  const fetch = useClient(rt);
  expect(await generateSngpcMovement({ from: today, to: today })).toMatchObject({
    ok: false, error: { code: "BUSINESS_RULE", message: expect.stringContaining("código de documento RG") },
  });
  expect(fetch.mock.calls.some(([url]) => String(url).includes("/sngpc_exports"))).toBe(false);
});

it("restringe exportações a gerente/RT e configurações ao gerente", async () => {
  useClient(clerk);
  expect(await generateSngpcMovement({ from: today, to: today })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  expect(await getSngpcSettings({})).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  useClient(rt);
  expect(await updateSngpcSettings({ transmitter_cpf: "01234567890" })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
});

it("lista ao RT só os códigos faltantes de tipos de documento usados", async () => {
  await db.query("update settings set sngpc_document_codes = '{}'");
  useClient(rt);
  expect(await getSngpcSettings({})).toEqual({
    ok: true, data: {
      pharmacy_cnpj: "00123456000102", transmitter_cpf: "01234567890", document_codes: {},
      missing: [expect.stringContaining("código de documento RG")],
    },
  });
});

it("recalcula as pendências e retorna o mesmo formato da consulta após salvar", async () => {
  await db.query("update settings set sngpc_document_codes = '{}'");
  useClient(await createUser(db, "admin"));
  expect(await getSngpcSettings()).toMatchObject({
    ok: true, data: { missing: [expect.stringContaining("RG")] },
  });
  const result = await updateSngpcSettings({ document_codes: { rg: "2" } });
  expect(result).toEqual({
    ok: true, data: {
      pharmacy_cnpj: "00123456000102", transmitter_cpf: "01234567890", document_codes: { rg: "2" }, missing: [],
    },
  });
  expect(await getSngpcSettings()).toEqual(result);
});

it("grava a data local da NF na entrada manual via RPC nomeada e a exporta", async () => {
  const product = await one<{ id: string }>("select id from products where classification = 'controlled'");
  const supplier = await one<{ id: string }>(
    "insert into suppliers(cnpj,legal_name) values ('11222333000181','Distribuidora de teste') returning id",
  );
  await db.query("update settings set sngpc_document_codes = '{\"rg\":\"2\"}'");
  useClient(rt);
  expect(await registerEntry({
    product_id: product.id, lot_number: "MANUAL", expires_on: "2099-12-31",
    quantity: 1, reason: "Entrada manual", supplier_id: supplier.id, invoice_number: "777", invoice_date: yesterday,
  })).toMatchObject({ ok: true });
  const result = await generateSngpcMovement({ from: today, to: today });
  if (!result.ok) throw new Error(result.error.message);
  expect(result.data.xml).toContain(`<dataNotaFiscal>${yesterday}</dataNotaFiscal>`);
});
