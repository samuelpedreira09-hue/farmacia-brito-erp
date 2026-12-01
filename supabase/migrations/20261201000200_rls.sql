-- =====================================================================
-- Farmácia Brito ERP — RLS e permissões
-- Papéis: admin (ADMIN/GERENTE) · pharmacist (FARMACÊUTICO RT) · clerk (BALCONISTA) · stock_keeper (ESTOQUISTA)
-- Princípio: anon não acessa nada; authenticated só via políticas; usuário inativo = sem papel = sem acesso.
-- =====================================================================

revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon;
revoke all on all sequences in schema public from anon;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'settings', 'manufacturers', 'suppliers', 'products', 'nfe_imports', 'nfe_import_items',
    'lots', 'sales', 'sale_items', 'prescriptions', 'dispensations', 'dispensation_items',
    'stock_movements', 'audit_log'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Qualquer usuário ativo (tem papel)
create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select public.current_app_role() is not null
$$;

-- profiles ------------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated
  using (public.is_active_user() or id = auth.uid());
create policy profiles_insert on public.profiles for insert to authenticated
  with check (public.has_role('admin'));
create policy profiles_update on public.profiles for update to authenticated
  using (public.has_role('admin') or id = auth.uid())
  with check (public.has_role('admin') or id = auth.uid());  -- papel/ativo protegidos por trigger

-- settings ------------------------------------------------------------
create policy settings_select on public.settings for select to authenticated using (public.is_active_user());
create policy settings_update on public.settings for update to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));

-- cadastros -----------------------------------------------------------
create policy manufacturers_select on public.manufacturers for select to authenticated using (public.is_active_user());
create policy manufacturers_write on public.manufacturers for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'stock_keeper'));
create policy manufacturers_update on public.manufacturers for update to authenticated
  using (public.has_role('admin', 'pharmacist', 'stock_keeper'));

create policy suppliers_select on public.suppliers for select to authenticated using (public.is_active_user());
create policy suppliers_insert on public.suppliers for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'stock_keeper'));
create policy suppliers_update on public.suppliers for update to authenticated
  using (public.has_role('admin', 'pharmacist', 'stock_keeper'));

create policy products_select on public.products for select to authenticated using (public.is_active_user());
create policy products_insert on public.products for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'stock_keeper'));
create policy products_update on public.products for update to authenticated
  using (public.has_role('admin', 'pharmacist', 'stock_keeper'));  -- preço: trigger exige admin

-- NF-e ----------------------------------------------------------------
create policy nfe_imports_select on public.nfe_imports for select to authenticated
  using (public.has_role('admin', 'pharmacist', 'stock_keeper'));
create policy nfe_imports_insert on public.nfe_imports for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'stock_keeper') and created_by = auth.uid());
create policy nfe_imports_update on public.nfe_imports for update to authenticated
  using (public.has_role('admin', 'pharmacist', 'stock_keeper') and status = 'draft');

create policy nfe_items_select on public.nfe_import_items for select to authenticated
  using (public.has_role('admin', 'pharmacist', 'stock_keeper'));
create policy nfe_items_insert on public.nfe_import_items for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'stock_keeper')
    and exists (select 1 from public.nfe_imports n where n.id = nfe_import_id and n.status = 'draft'));
create policy nfe_items_update on public.nfe_import_items for update to authenticated
  using (public.has_role('admin', 'pharmacist', 'stock_keeper')
    and exists (select 1 from public.nfe_imports n where n.id = nfe_import_id and n.status = 'draft'));

-- lotes ---------------------------------------------------------------
create policy lots_select on public.lots for select to authenticated using (public.is_active_user());
create policy lots_insert on public.lots for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'stock_keeper') and created_by = auth.uid());
create policy lots_update on public.lots for update to authenticated
  using (public.has_role('admin'));   -- correção de cadastro de lote: só gerente (auditado)

-- vendas --------------------------------------------------------------
create policy sales_select on public.sales for select to authenticated using (public.is_active_user());
create policy sales_insert on public.sales for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'clerk') and sold_by = auth.uid());
create policy sales_update on public.sales for update to authenticated
  using (public.has_role('admin', 'pharmacist', 'clerk') and (sold_by = auth.uid() or public.has_role('admin')));

create policy sale_items_select on public.sale_items for select to authenticated using (public.is_active_user());
create policy sale_items_insert on public.sale_items for insert to authenticated
  with check (exists (select 1 from public.sales s where s.id = sale_id and s.status = 'open'
    and (s.sold_by = auth.uid() or public.has_role('admin'))));

-- receitas e dispensação ---------------------------------------------
create policy prescriptions_select on public.prescriptions for select to authenticated
  using (public.has_role('admin', 'pharmacist', 'clerk'));
create policy prescriptions_insert on public.prescriptions for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'clerk') and created_by = auth.uid());

create policy dispensations_select on public.dispensations for select to authenticated
  using (public.has_role('admin', 'pharmacist', 'clerk'));
create policy dispensations_insert on public.dispensations for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'clerk') and created_by = auth.uid() and status = 'pending');
create policy dispensations_update on public.dispensations for update to authenticated
  using (public.has_role('admin', 'pharmacist', 'clerk'));  -- finalizar: trigger exige RT

create policy dispensation_items_select on public.dispensation_items for select to authenticated
  using (public.has_role('admin', 'pharmacist', 'clerk'));
create policy dispensation_items_insert on public.dispensation_items for insert to authenticated
  with check (exists (select 1 from public.dispensations d where d.id = dispensation_id and d.status = 'pending'));

-- movimentações -------------------------------------------------------
create policy stock_movements_select on public.stock_movements for select to authenticated
  using (public.is_active_user());
create policy stock_movements_insert on public.stock_movements for insert to authenticated
  with check (
    user_id = auth.uid() and (
      (type in ('sale', 'return') and public.has_role('admin', 'pharmacist', 'clerk'))
      or (type in ('entry', 'adjustment', 'loss', 'expiry', 'transfer', 'inventory')
          and public.has_role('admin', 'pharmacist', 'stock_keeper'))
    )
  );
-- sem políticas de update/delete: negado por RLS e por trigger

-- auditoria -----------------------------------------------------------
create policy audit_log_select on public.audit_log for select to authenticated
  using (public.has_role('admin'));
-- inserts só pelos triggers (security definer)

-- Grants (Supabase já concede ao role authenticated; explicitamos o mínimo) --
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
grant insert, update on public.profiles, public.settings, public.manufacturers, public.suppliers,
  public.products, public.nfe_imports, public.nfe_import_items, public.lots, public.sales,
  public.dispensations to authenticated;
grant insert on public.sale_items, public.prescriptions, public.dispensation_items,
  public.stock_movements to authenticated;
revoke insert, update, delete on public.audit_log from authenticated;
grant execute on function public.register_movements(jsonb), public.expiry_status(date, date),
  public.app_today(), public.current_app_role(), public.has_role(public.app_role[]),
  public.is_active_user() to authenticated;

-- Storage (buckets privados) — aplicado só quando o schema storage existe (Supabase)
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values
      ('nfe-xml', 'nfe-xml', false), ('prescriptions', 'prescriptions', false)
    on conflict (id) do nothing;
    execute $p$create policy nfe_xml_rw on storage.objects for all to authenticated
      using (bucket_id = 'nfe-xml' and public.has_role('admin', 'pharmacist', 'stock_keeper'))
      with check (bucket_id = 'nfe-xml' and public.has_role('admin', 'pharmacist', 'stock_keeper'))$p$;
    execute $p$create policy prescriptions_rw on storage.objects for all to authenticated
      using (bucket_id = 'prescriptions' and public.has_role('admin', 'pharmacist', 'clerk'))
      with check (bucket_id = 'prescriptions' and public.has_role('admin', 'pharmacist', 'clerk'))$p$;
  end if;
end $$;
