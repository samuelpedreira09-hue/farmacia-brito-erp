-- =====================================================================
-- F3 — Usuários e permissões (ADR-022). Dono: Maestro.
-- profiles.email (o app não lê auth.users) + trava do último gerente ativo.
-- =====================================================================
alter table public.profiles add column email text;
update public.profiles p set email = u.email from auth.users u where u.id = p.id and p.email is null;
create unique index profiles_email_idx on public.profiles (lower(email)) where email is not null;

-- Nunca deixar o sistema sem gerente ativo (rebaixar ou desativar o último admin é recusado)
create or replace function public.profiles_last_admin_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'admin' and old.active
     and (new.role <> 'admin' or not new.active)
     and not exists (select 1 from public.profiles where role = 'admin' and active and id <> old.id) then
    raise exception 'Não é possível rebaixar ou desativar o último gerente ativo.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger profiles_last_admin_guard before update on public.profiles
  for each row execute function public.profiles_last_admin_guard();
revoke all on function public.profiles_last_admin_guard() from public, anon, authenticated;

-- Fila de usuários para a tela (sem dados sensíveis além do e-mail)
create view public.v_user_rows with (security_invoker = true) as
  select p.id, p.full_name, p.email, p.role, p.active, p.crf_number, p.crf_uf, p.created_at, p.updated_at,
         public.search_normalize(concat_ws(' ', p.full_name, p.email, p.crf_number)) as search_text
  from public.profiles p;
grant select on public.v_user_rows to authenticated;

-- Perfil criado sem e-mail recebe o do auth.users (convite pelo app já envia; isto cobre os outros caminhos)
create or replace function public.profiles_email_from_auth() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email is null then
    select u.email into new.email from auth.users u where u.id = new.id;
  end if;
  return new;
end $$;
create trigger profiles_email_from_auth before insert on public.profiles
  for each row execute function public.profiles_email_from_auth();
revoke all on function public.profiles_email_from_auth() from public, anon, authenticated;

-- Reforço (observação do T2): sugestão de compra só para gerente, RT e estoquista, também na chamada direta da RPC
create or replace function public.report_purchase_suggestion(p_cover_days integer default 30, p_history_days integer default 90)
returns table (product_id uuid, product_name text, sellable_balance integer, min_stock integer,
               avg_daily_sales numeric, suggested_quantity integer, last_unit_cost numeric,
               supplier_id uuid, supplier_name text)
language plpgsql stable security invoker set search_path = public as $$
begin
  if not public.has_role('admin', 'pharmacist', 'stock_keeper') then
    raise exception 'Seu perfil não tem acesso à sugestão de compra.' using errcode = '42501';
  end if;
  return query
  with hist as (
    select si.product_id, sum(si.quantity)::numeric / greatest(p_history_days, 1) as avg_daily
    from public.sale_items si join public.sales s on s.id = si.sale_id
    where s.status = 'completed'
      and (s.completed_at at time zone 'America/Bahia')::date > public.app_today() - p_history_days
    group by si.product_id
  ), last_lot as (
    select distinct on (l.product_id) l.product_id, l.supplier_id, l.unit_cost
    from public.lots l order by l.product_id, l.created_at desc
  ), calc as (
    select p.id, p.name, ps.sellable_balance, p.min_stock, coalesce(h.avg_daily, 0) as avg_daily,
           greatest(0, ceil(p.min_stock + coalesce(h.avg_daily, 0) * p_cover_days - ps.sellable_balance))::integer as suggested,
           ll.unit_cost, ll.supplier_id
    from public.products p
    join public.product_stock ps on ps.product_id = p.id
    left join hist h on h.product_id = p.id
    left join last_lot ll on ll.product_id = p.id
    where p.active
  )
  select c.id, c.name, c.sellable_balance, c.min_stock, round(c.avg_daily, 4), c.suggested,
         c.unit_cost, c.supplier_id, s.trade_name
  from calc c left join public.suppliers s on s.id = c.supplier_id
  where c.suggested > 0
  order by c.suggested desc, c.name;
end $$;
