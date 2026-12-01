-- =====================================================================
-- Endurecimento de permissões (achados dos advisors do Supabase, ADR-012).
-- O Supabase concede ALL (inclusive DELETE e TRUNCATE, que ignora RLS) a anon/authenticated
-- por default privileges. Aqui zeramos tudo e regranteamos só o mínimo.
-- Dono: Maestro.
-- =====================================================================

-- 1) Zera privilégios de anon e authenticated no schema public
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- 2) Objetos futuros criados pelo dono das migrações não herdam grants automáticos
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

-- 3) Regrant mínimo para authenticated (RLS continua valendo)
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;   -- tabelas + views (security_invoker)
grant insert, update on public.profiles, public.settings, public.manufacturers, public.suppliers,
  public.products, public.nfe_imports, public.nfe_import_items, public.lots, public.sales,
  public.dispensations to authenticated;
grant insert on public.sale_items, public.prescriptions, public.dispensation_items,
  public.stock_movements to authenticated;
grant usage on all sequences in schema public to authenticated;

-- Funções chamáveis (RPC) ou usadas por políticas RLS. Funções de trigger NÃO recebem EXECUTE:
-- o disparo do trigger não exige privilégio do usuário.
grant execute on function
  public.register_movements(jsonb),
  public.register_entry(uuid, text, date, integer, text, date, numeric, uuid, text, uuid),
  public.expiry_status(date, date),
  public.app_today(),
  public.current_app_role(),
  public.has_role(public.app_role[]),
  public.is_active_user(),
  public.search_normalize(text)
to authenticated;

-- 4) search_path fixo nas funções que ainda não tinham
alter function public.app_today() set search_path = public;
alter function public.set_updated_at() set search_path = public;
alter function public.expiry_status(date, date) set search_path = public;
alter function public.forbid_mutation() set search_path = public;
alter function public.search_normalize(text) set search_path = public;
