-- =====================================================================
-- F4 — Guardas de integridade (achados da auditoria F4-T2-01; ADR-026). Dono: Maestro.
-- 1) Vendas, dispensações, receitas, inventário e NF-e (rascunho e confirmação) só pelas RPCs oficiais.
--    As RPCs ligam um marcador de transação (set_config local); triggers recusam escrita direta.
--    set_config não é exposto pelo PostgREST (fica em pg_catalog), então o cliente não forja o marcador.
-- 2) Trava do último gerente serializada (advisory lock).
-- 3) E-mail e CRF do perfil: só o gerente altera.
-- =====================================================================

create or replace function public.app_trusted_op() returns boolean
language sql stable set search_path = public as $$
  select coalesce(current_setting('app.trusted_op', true), '') = 'on'
$$;


-- ---------- guarda genérica ----------
create or replace function public.require_trusted_op() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.app_trusted_op() or auth.uid() is null then  -- auth.uid() nulo = serviço/migração/seed
    return coalesce(new, old);
  end if;
  -- Exceções legítimas de escrita direta
  if tg_table_name = 'inventory_counts' and tg_op = 'INSERT' then return new; end if;
  if tg_table_name = 'nfe_imports' and tg_op = 'UPDATE' then
    -- IF aninhado: o AND do PL/pgSQL não garante curto-circuito, e status de outras tabelas não tem 'draft'
    -- só a troca de status draft → cancelled; qualquer outro campo alterado junto é recusado
    if old.status::text = 'draft' and new.status::text = 'cancelled'
       and (to_jsonb(new) - 'status') = (to_jsonb(old) - 'status') then return new; end if;
  end if;
  raise exception 'Operação permitida só pelo fluxo oficial do sistema (%).', tg_table_name using errcode = '42501';
end $$;
revoke all on function public.require_trusted_op() from public, anon, authenticated;

create trigger sales_trusted before insert or update on public.sales
  for each row execute function public.require_trusted_op();
create trigger sale_items_trusted before insert or update on public.sale_items
  for each row execute function public.require_trusted_op();
create trigger prescriptions_trusted before insert or update on public.prescriptions
  for each row execute function public.require_trusted_op();
create trigger dispensations_trusted before insert or update on public.dispensations
  for each row execute function public.require_trusted_op();
create trigger dispensation_items_trusted before insert or update on public.dispensation_items
  for each row execute function public.require_trusted_op();
create trigger inventory_counts_trusted before insert or update on public.inventory_counts
  for each row execute function public.require_trusted_op();
create trigger inventory_count_items_trusted before insert or update on public.inventory_count_items
  for each row execute function public.require_trusted_op();
create trigger nfe_imports_trusted before insert or update on public.nfe_imports
  for each row execute function public.require_trusted_op();
create trigger nfe_import_items_trusted before insert or update on public.nfe_import_items
  for each row execute function public.require_trusted_op();

-- ---------- RPCs oficiais ligam o marcador (wrappers: o corpo original continua igual) ----------
-- Renomeia cada RPC para _impl e cria o wrapper público com a MESMA assinatura.
alter function public.register_sale(jsonb) rename to register_sale_impl;
create function public.register_sale(p_lines jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
begin perform set_config('app.trusted_op', 'on', true); return public.register_sale_impl(p_lines); end $$;

alter function public.cancel_sale(uuid, text) rename to cancel_sale_impl;
create function public.cancel_sale(p_sale_id uuid, p_reason text) returns jsonb
language plpgsql security invoker set search_path = public as $$
begin perform set_config('app.trusted_op', 'on', true); return public.cancel_sale_impl(p_sale_id, p_reason); end $$;

alter function public.create_dispensation(jsonb, jsonb) rename to create_dispensation_impl;
create function public.create_dispensation(p_prescription jsonb, p_lines jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
begin perform set_config('app.trusted_op', 'on', true); return public.create_dispensation_impl(p_prescription, p_lines); end $$;

alter function public.finalize_dispensation(uuid) rename to finalize_dispensation_impl;
create function public.finalize_dispensation(p_dispensation_id uuid) returns jsonb
language plpgsql security invoker set search_path = public as $$
begin perform set_config('app.trusted_op', 'on', true); return public.finalize_dispensation_impl(p_dispensation_id); end $$;

alter function public.cancel_dispensation(uuid) rename to cancel_dispensation_impl;
create function public.cancel_dispensation(p_dispensation_id uuid) returns public.dispensations
language plpgsql security invoker set search_path = public as $$
begin perform set_config('app.trusted_op', 'on', true); return public.cancel_dispensation_impl(p_dispensation_id); end $$;

alter function public.record_inventory_count(uuid, uuid, integer) rename to record_inventory_count_impl;
create function public.record_inventory_count(p_count_id uuid, p_lot_id uuid, p_counted integer)
returns public.inventory_count_items
language plpgsql security invoker set search_path = public as $$
begin perform set_config('app.trusted_op', 'on', true); return public.record_inventory_count_impl(p_count_id, p_lot_id, p_counted); end $$;

alter function public.close_inventory(uuid) rename to close_inventory_impl;
create function public.close_inventory(p_count_id uuid) returns setof public.stock_movements
language plpgsql security invoker set search_path = public as $$
begin perform set_config('app.trusted_op', 'on', true); return query select * from public.close_inventory_impl(p_count_id); end $$;

alter function public.create_nfe_draft(jsonb, jsonb) rename to create_nfe_draft_impl;
create function public.create_nfe_draft(p_import jsonb, p_items jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
begin perform set_config('app.trusted_op', 'on', true); return public.create_nfe_draft_impl(p_import, p_items); end $$;

alter function public.confirm_nfe_import(uuid, jsonb) rename to confirm_nfe_import_impl;
create function public.confirm_nfe_import(p_import_id uuid, p_items jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
begin perform set_config('app.trusted_op', 'on', true); return public.confirm_nfe_import_impl(p_import_id, p_items); end $$;

-- As _impl rodam como o mesmo usuário (security invoker), então precisam de EXECUTE para authenticated.
-- Chamá-las direto não fura nada: sem o marcador, os triggers recusam a escrita.
revoke all on function public.register_sale_impl(jsonb), public.cancel_sale_impl(uuid, text),
  public.create_dispensation_impl(jsonb, jsonb), public.finalize_dispensation_impl(uuid),
  public.cancel_dispensation_impl(uuid), public.record_inventory_count_impl(uuid, uuid, integer),
  public.close_inventory_impl(uuid), public.confirm_nfe_import_impl(uuid, jsonb), public.create_nfe_draft_impl(jsonb, jsonb)
  from public, anon;
revoke all on function public.register_sale(jsonb), public.cancel_sale(uuid, text),
  public.create_dispensation(jsonb, jsonb), public.finalize_dispensation(uuid),
  public.cancel_dispensation(uuid), public.record_inventory_count(uuid, uuid, integer),
  public.close_inventory(uuid), public.confirm_nfe_import(uuid, jsonb), public.create_nfe_draft(jsonb, jsonb)
  from public, anon;
-- (o Supabase concede EXECUTE a anon por padrão em funções novas)
revoke all on function public.app_trusted_op() from public, anon;
grant execute on function public.app_trusted_op() to authenticated;  -- usada pelos triggers (invoker)
grant execute on function public.register_sale(jsonb), public.cancel_sale(uuid, text),
  public.create_dispensation(jsonb, jsonb), public.finalize_dispensation(uuid),
  public.cancel_dispensation(uuid), public.record_inventory_count(uuid, uuid, integer),
  public.close_inventory(uuid), public.confirm_nfe_import(uuid, jsonb), public.create_nfe_draft(jsonb, jsonb)
  to authenticated;

-- ---------- 2) último gerente: serializa ----------
create or replace function public.profiles_last_admin_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'admin' and old.active and (new.role <> 'admin' or not new.active) then
    perform pg_advisory_xact_lock(hashtext('farmacia_brito.last_admin'));
    if not exists (select 1 from public.profiles where role = 'admin' and active and id <> old.id) then
      raise exception 'Não é possível rebaixar ou desativar o último gerente ativo.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

-- ---------- 3) e-mail e CRF: só o gerente ----------
create or replace function public.profiles_identity_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and (new.email, new.crf_number, new.crf_uf) is distinct from (old.email, old.crf_number, old.crf_uf)
     and not public.has_role('admin') then
    raise exception 'Somente gerente/administrador altera e-mail e CRF.' using errcode = 'P0003';
  end if;
  return new;
end $$;
create trigger profiles_identity_guard before update on public.profiles
  for each row execute function public.profiles_identity_guard();
revoke all on function public.profiles_identity_guard() from public, anon, authenticated;
