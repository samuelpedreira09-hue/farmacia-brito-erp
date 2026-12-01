-- =====================================================================
-- Performance de RLS e FKs (advisors do Supabase, ADR-012).
-- (select auth.uid()) é avaliado uma vez por consulta (initplan), não por linha.
-- Dono: Maestro.
-- =====================================================================

drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (public.is_active_user() or id = (select auth.uid()));

drop policy profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (public.has_role('admin') or id = (select auth.uid()))
  with check (public.has_role('admin') or id = (select auth.uid()));

drop policy nfe_imports_insert on public.nfe_imports;
create policy nfe_imports_insert on public.nfe_imports for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'stock_keeper') and created_by = (select auth.uid()));

drop policy lots_insert on public.lots;
create policy lots_insert on public.lots for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'stock_keeper') and created_by = (select auth.uid()));

drop policy sales_insert on public.sales;
create policy sales_insert on public.sales for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'clerk') and sold_by = (select auth.uid()));

drop policy sales_update on public.sales;
create policy sales_update on public.sales for update to authenticated
  using (public.has_role('admin', 'pharmacist', 'clerk')
    and (sold_by = (select auth.uid()) or public.has_role('admin')));

drop policy sale_items_insert on public.sale_items;
create policy sale_items_insert on public.sale_items for insert to authenticated
  with check (exists (select 1 from public.sales s where s.id = sale_id and s.status = 'open'
    and (s.sold_by = (select auth.uid()) or public.has_role('admin'))));

drop policy prescriptions_insert on public.prescriptions;
create policy prescriptions_insert on public.prescriptions for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'clerk') and created_by = (select auth.uid()));

drop policy dispensations_insert on public.dispensations;
create policy dispensations_insert on public.dispensations for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'clerk') and created_by = (select auth.uid())
    and status = 'pending');

drop policy stock_movements_insert on public.stock_movements;
create policy stock_movements_insert on public.stock_movements for insert to authenticated
  with check (
    user_id = (select auth.uid()) and (
      (type in ('sale', 'return') and public.has_role('admin', 'pharmacist', 'clerk'))
      or (type in ('entry', 'adjustment', 'loss', 'expiry', 'transfer', 'inventory')
          and public.has_role('admin', 'pharmacist', 'stock_keeper'))
    )
  );

-- Índices de FKs usadas em joins/filtros frequentes
create index sale_items_sale_idx on public.sale_items (sale_id);
create index sale_items_product_idx on public.sale_items (product_id);
create index dispensation_items_dispensation_idx on public.dispensation_items (dispensation_id);
create index dispensation_items_lot_idx on public.dispensation_items (lot_id);
create index dispensations_prescription_idx on public.dispensations (prescription_id);
create index dispensations_sale_idx on public.dispensations (sale_id) where sale_id is not null;
create index stock_movements_user_idx on public.stock_movements (user_id);
create index stock_movements_dispensation_idx on public.stock_movements (dispensation_id) where dispensation_id is not null;
create index stock_movements_nfe_idx on public.stock_movements (nfe_import_id) where nfe_import_id is not null;
create index lots_supplier_idx on public.lots (supplier_id);
create index lots_nfe_idx on public.lots (nfe_import_id) where nfe_import_id is not null;
create index products_manufacturer_idx on public.products (manufacturer_id);
create index nfe_import_items_product_idx on public.nfe_import_items (matched_product_id);
create index nfe_imports_supplier_idx on public.nfe_imports (supplier_id);
create index sales_sold_by_idx on public.sales (sold_by);
