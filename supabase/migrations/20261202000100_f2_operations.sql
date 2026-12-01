-- =====================================================================
-- F2 — Inventário, venda no Balcão, confirmação de NF-e e resumo do Dashboard (ADR-014).
-- Todas as operações que gravam são atômicas (uma função = uma transação) e security invoker
-- (RLS e triggers de estoque valem para o usuário). Dono: Maestro.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Inventário
-- ---------------------------------------------------------------------
create type public.inventory_status as enum ('open', 'closed', 'cancelled');

create table public.inventory_counts (
  id           uuid primary key default gen_random_uuid(),
  description  text not null check (length(trim(description)) > 0),
  status       public.inventory_status not null default 'open',
  started_by   uuid not null default auth.uid() references public.profiles (id),
  started_at   timestamptz not null default now(),
  closed_by    uuid references public.profiles (id),
  closed_at    timestamptz,
  constraint closed_fields check ((status = 'closed') = (closed_by is not null and closed_at is not null))
);
create index inventory_counts_status_idx on public.inventory_counts (status, started_at desc);

create table public.inventory_count_items (
  id          uuid primary key default gen_random_uuid(),
  count_id    uuid not null references public.inventory_counts (id) on delete cascade,
  lot_id      uuid not null references public.lots (id),
  product_id  uuid not null references public.products (id),
  counted     integer not null check (counted >= 0),
  counted_by  uuid not null default auth.uid() references public.profiles (id),
  counted_at  timestamptz not null default now(),
  unique (count_id, lot_id)
);
create index inventory_count_items_lot_idx on public.inventory_count_items (lot_id);

alter table public.stock_movements
  add constraint stock_movements_inventory_count_fkey
  foreign key (inventory_count_id) references public.inventory_counts (id);
create index stock_movements_inventory_idx on public.stock_movements (inventory_count_id) where inventory_count_id is not null;

alter table public.inventory_counts enable row level security;
alter table public.inventory_count_items enable row level security;

create policy inventory_counts_select on public.inventory_counts for select to authenticated
  using (public.is_active_user());
create policy inventory_counts_insert on public.inventory_counts for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'stock_keeper') and started_by = (select auth.uid()) and status = 'open');
create policy inventory_counts_update on public.inventory_counts for update to authenticated
  using (public.has_role('admin', 'pharmacist', 'stock_keeper') and status = 'open')
  with check (public.has_role('admin', 'pharmacist', 'stock_keeper'));

create policy inventory_items_select on public.inventory_count_items for select to authenticated
  using (public.is_active_user());
create policy inventory_items_insert on public.inventory_count_items for insert to authenticated
  with check (public.has_role('admin', 'pharmacist', 'stock_keeper') and counted_by = (select auth.uid())
    and exists (select 1 from public.inventory_counts c where c.id = count_id and c.status = 'open'));
create policy inventory_items_update on public.inventory_count_items for update to authenticated
  using (public.has_role('admin', 'pharmacist', 'stock_keeper')
    and exists (select 1 from public.inventory_counts c where c.id = count_id and c.status = 'open'))
  with check (counted_by = (select auth.uid()));

grant select, insert, update on public.inventory_counts, public.inventory_count_items to authenticated;

create trigger inventory_counts_audit after insert or update or delete on public.inventory_counts
  for each row execute function public.audit_trigger();
create trigger inventory_count_items_audit after insert or update or delete on public.inventory_count_items
  for each row execute function public.audit_trigger();

-- Lança a contagem de um lote (recontagem substitui a anterior, mantendo auditoria)
create or replace function public.record_inventory_count(p_count_id uuid, p_lot_id uuid, p_counted integer)
returns public.inventory_count_items
language plpgsql security invoker set search_path = public as $$
declare
  v_product uuid;
  r public.inventory_count_items;
begin
  if p_counted is null or p_counted < 0 then
    raise exception 'A quantidade contada não pode ser negativa.' using errcode = 'P0001';
  end if;
  select product_id into v_product from public.lots where id = p_lot_id;
  if v_product is null then
    raise exception 'Lote não encontrado.' using errcode = 'P0001';
  end if;
  insert into public.inventory_count_items (count_id, lot_id, product_id, counted)
  values (p_count_id, p_lot_id, v_product, p_counted)
  on conflict (count_id, lot_id) do update
    set counted = excluded.counted, counted_by = (select auth.uid()), counted_at = now()
  returning * into r;
  return r;
end $$;

-- Fecha o inventário: diferença = contado − saldo NO FECHAMENTO, lançada como movimento 'inventory'.
-- Controlado/antimicrobiano com diferença exige RT (trigger stock_movements_guard).
create or replace function public.close_inventory(p_count_id uuid)
returns setof public.stock_movements
language plpgsql security invoker set search_path = public as $$
declare
  v_count public.inventory_counts;
  it record;
  r public.stock_movements;
begin
  select * into v_count from public.inventory_counts where id = p_count_id;  -- sem FOR UPDATE: a política de UPDATE esconderia registros fechados
  if v_count.id is null then
    raise exception 'Inventário não encontrado.' using errcode = 'P0001';
  end if;
  if v_count.status <> 'open' then
    raise exception 'Este inventário não está aberto.' using errcode = 'P0001';
  end if;
  -- trava contra fechamento concorrente; se outro fechou antes, a linha some (RLS de UPDATE)
  perform 1 from public.inventory_counts where id = p_count_id and status = 'open' for update;
  if not found then
    raise exception 'Este inventário não está aberto.' using errcode = 'P0001';
  end if;

  for it in
    select i.lot_id, i.product_id, i.counted, coalesce(sum(m.quantity), 0)::integer as balance
    from public.inventory_count_items i
    left join public.stock_movements m on m.lot_id = i.lot_id
    where i.count_id = p_count_id
    group by i.lot_id, i.product_id, i.counted
  loop
    if it.counted <> it.balance then
      insert into public.stock_movements (lot_id, product_id, type, quantity, reason, inventory_count_id)
      values (it.lot_id, it.product_id, 'inventory', it.counted - it.balance,
              'Inventário: ' || v_count.description, p_count_id)
      returning * into r;
      return next r;
    end if;
  end loop;

  update public.inventory_counts
     set status = 'closed', closed_by = (select auth.uid()), closed_at = now()
   where id = p_count_id;
end $$;

-- ---------------------------------------------------------------------
-- Venda no Balcão (F2: sem controlados/antimicrobianos — esses exigem dispensação na F3)
-- p_lines: [{ "product_id": uuid, "quantity": int, "allocations": [{ "lot_id": uuid, "quantity": int }] }]
-- O preço vem SEMPRE de products.sale_price (nunca do cliente). As alocações vêm do plano FEFO do T2;
-- o trigger revalida vencimento e saldo de cada lote.
-- ---------------------------------------------------------------------
create or replace function public.register_sale(p_lines jsonb)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_sale     public.sales;
  v_line     jsonb;
  v_alloc    jsonb;
  v_product  public.products;
  v_qty      integer;
  v_sum      integer;
  v_total    numeric(14, 2) := 0;
  v_movs     jsonb := '[]'::jsonb;
  v_items    jsonb := '[]'::jsonb;
  v_item     public.sale_items;
  v_mov      public.stock_movements;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'A venda precisa de ao menos um item.' using errcode = 'P0001';
  end if;

  insert into public.sales (status) values ('open') returning * into v_sale;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    select * into v_product from public.products where id = (v_line ->> 'product_id')::uuid;
    if v_product.id is null or not v_product.active then
      raise exception 'Produto não encontrado ou inativo.' using errcode = 'P0001';
    end if;
    if v_product.classification in ('controlled', 'antimicrobial') then
      raise exception '% exige receita e dispensação pelo farmacêutico RT (módulo Controlados).', v_product.name
        using errcode = 'P0003';
    end if;
    v_qty := (v_line ->> 'quantity')::integer;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Quantidade inválida para %.', v_product.name using errcode = 'P0001';
    end if;
    select coalesce(sum((a ->> 'quantity')::integer), 0) into v_sum
      from jsonb_array_elements(coalesce(v_line -> 'allocations', '[]'::jsonb)) a;
    if v_sum <> v_qty then
      raise exception 'Alocação por lote de % não fecha com a quantidade vendida.', v_product.name using errcode = 'P0001';
    end if;

    insert into public.sale_items (sale_id, product_id, quantity, unit_price)
    values (v_sale.id, v_product.id, v_qty, v_product.sale_price)
    returning * into v_item;
    v_items := v_items || to_jsonb(v_item);
    v_total := v_total + v_qty * v_product.sale_price;

    for v_alloc in select * from jsonb_array_elements(v_line -> 'allocations') loop
      insert into public.stock_movements (lot_id, product_id, type, quantity, reason, sale_id)
      values ((v_alloc ->> 'lot_id')::uuid, v_product.id, 'sale', -((v_alloc ->> 'quantity')::integer),
              'Venda no balcão', v_sale.id)
      returning * into v_mov;
      v_movs := v_movs || to_jsonb(v_mov);
    end loop;
  end loop;

  update public.sales set status = 'completed', completed_at = now(), total_amount = v_total
   where id = v_sale.id
   returning * into v_sale;

  return jsonb_build_object('sale', to_jsonb(v_sale), 'items', v_items, 'movements', v_movs);
end $$;

-- ---------------------------------------------------------------------
-- NF-e: confirmação da conferência (cria fornecedor e produtos novos, lotes e entradas)
-- p_items: [{ "item_id": uuid, "product_id": uuid | null, "new_product": {...} | null,
--             "lot_number": text, "expires_on": date, "manufactured_on": date | null }]
-- Todos os itens da nota precisam de decisão. new_product: name, ean, active_ingredient, presentation,
-- ncm, anvisa_registry, classification, controlled_list, sale_price, pmc, manufacturer_id, min_stock.
-- Fornecedor: se nfe_imports.supplier_id for nulo, cria a partir de parsed->'emit'
--   {cnpj, legal_name, trade_name, state_registration, phone, email, address}.
-- ---------------------------------------------------------------------
drop policy nfe_imports_update on public.nfe_imports;
create policy nfe_imports_update on public.nfe_imports for update to authenticated
  using (public.has_role('admin', 'pharmacist', 'stock_keeper') and status = 'draft')
  with check (public.has_role('admin', 'pharmacist', 'stock_keeper'));

create or replace function public.confirm_nfe_import(p_import_id uuid, p_items jsonb)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_nfe       public.nfe_imports;
  v_item      public.nfe_import_items;
  v_dec       jsonb;
  v_np        jsonb;
  v_emit      jsonb;
  v_supplier  uuid;
  v_product   uuid;
  v_entries   jsonb := '[]'::jsonb;
  v_created   jsonb := '[]'::jsonb;
  v_total     integer;
  v_decided   integer;
begin
  select * into v_nfe from public.nfe_imports where id = p_import_id;  -- sem FOR UPDATE: a política de UPDATE esconderia notas confirmadas
  if v_nfe.id is null then
    raise exception 'Importação de NF-e não encontrada.' using errcode = 'P0001';
  end if;
  if v_nfe.status <> 'draft' then
    raise exception 'Esta NF-e já foi confirmada ou cancelada.' using errcode = 'P0001';
  end if;
  -- trava contra confirmação concorrente; se outra confirmou antes, a linha some (RLS de UPDATE)
  perform 1 from public.nfe_imports where id = p_import_id and status = 'draft' for update;
  if not found then
    raise exception 'Esta NF-e já foi confirmada ou cancelada.' using errcode = 'P0001';
  end if;

  select count(*) into v_total from public.nfe_import_items where nfe_import_id = p_import_id;
  select count(distinct (d ->> 'item_id')) into v_decided
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) d
    join public.nfe_import_items i on i.id = (d ->> 'item_id')::uuid and i.nfe_import_id = p_import_id;
  if v_decided <> v_total or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) <> v_total then
    raise exception 'Confira todos os % itens da nota antes de confirmar.', v_total using errcode = 'P0001';
  end if;

  v_supplier := v_nfe.supplier_id;
  if v_supplier is null then
    v_emit := v_nfe.parsed -> 'emit';
    insert into public.suppliers (cnpj, legal_name, trade_name, state_registration, phone, email, address)
    values (v_nfe.supplier_cnpj, coalesce(v_emit ->> 'legal_name', 'Fornecedor ' || v_nfe.supplier_cnpj),
            v_emit ->> 'trade_name', v_emit ->> 'state_registration', v_emit ->> 'phone', v_emit ->> 'email',
            v_emit -> 'address')
    on conflict (cnpj) do nothing
    returning id into v_supplier;
    if v_supplier is null then
      select id into v_supplier from public.suppliers where cnpj = v_nfe.supplier_cnpj;
    end if;
  end if;

  for v_dec in select * from jsonb_array_elements(p_items) loop
    select * into v_item from public.nfe_import_items where id = (v_dec ->> 'item_id')::uuid;
    v_product := (v_dec ->> 'product_id')::uuid;
    v_np := v_dec -> 'new_product';

    if v_product is null and (v_np is null or jsonb_typeof(v_np) <> 'object') then
      raise exception 'Item %: escolha um produto existente ou cadastre um novo.', v_item.item_number using errcode = 'P0001';
    end if;
    if v_product is null then
      insert into public.products (name, ean, active_ingredient, presentation, ncm, anvisa_registry,
                                   classification, controlled_list, cost_price, sale_price, pmc,
                                   manufacturer_id, min_stock)
      values (v_np ->> 'name', nullif(v_np ->> 'ean', ''), v_np ->> 'active_ingredient', v_np ->> 'presentation',
              nullif(v_np ->> 'ncm', ''), nullif(v_np ->> 'anvisa_registry', ''),
              coalesce((v_np ->> 'classification')::public.product_class, 'free'),
              (v_np ->> 'controlled_list')::public.controlled_list,
              v_item.unit_cost, coalesce((v_np ->> 'sale_price')::numeric, 0), (v_np ->> 'pmc')::numeric,
              (v_np ->> 'manufacturer_id')::uuid, coalesce((v_np ->> 'min_stock')::integer, 0))
      returning id into v_product;
      v_created := v_created || to_jsonb(v_product);
    end if;

    update public.nfe_import_items set matched_product_id = v_product where id = v_item.id;

    v_entries := v_entries || public.register_entry(
      v_product,
      v_dec ->> 'lot_number',
      (v_dec ->> 'expires_on')::date,
      v_item.quantity,
      'NF-e ' || v_nfe.number || '/' || v_nfe.series,
      (v_dec ->> 'manufactured_on')::date,
      v_item.unit_cost,
      v_supplier,
      v_nfe.number,
      v_nfe.id
    );
  end loop;

  update public.nfe_imports
     set status = 'confirmed', supplier_id = v_supplier, confirmed_by = (select auth.uid()), confirmed_at = now()
   where id = p_import_id
   returning * into v_nfe;

  return jsonb_build_object('import', to_jsonb(v_nfe), 'entries', v_entries, 'created_product_ids', v_created);
end $$;

-- ---------------------------------------------------------------------
-- Dashboard (contrato DashboardSummary). Valor de estoque/perdas usa o custo do lote
-- (ou o custo do produto quando o lote não tem custo).
-- ---------------------------------------------------------------------
create or replace function public.dashboard_summary(p_today date default public.app_today())
returns jsonb
language sql stable security invoker set search_path = public as $$
  with lb as (
    select b.lot_id, b.product_id, b.balance, b.expires_on, b.expiry_status,
           (b.expires_on - p_today) as days,
           coalesce(l.unit_cost, p.cost_price) as unit_cost
    from public.lot_balances b
    join public.lots l on l.id = b.lot_id
    join public.products p on p.id = b.product_id
    where b.balance > 0
  ),
  ps as (
    select s.*, p.name, p.active, p.cost_price
    from public.product_stock s join public.products p on p.id = s.product_id
  ),
  month_losses as (
    select coalesce(sum(-m.quantity * coalesce(l.unit_cost, p.cost_price)), 0) as value
    from public.stock_movements m
    join public.lots l on l.id = m.lot_id
    join public.products p on p.id = m.product_id
    where m.type in ('loss', 'expiry')
      and (m.occurred_at at time zone 'America/Bahia')::date >= date_trunc('month', p_today)::date
      and (m.occurred_at at time zone 'America/Bahia')::date <= p_today
  ),
  weeks as (
    select (date_trunc('week', p_today)::date + 7 * g) as week_start from generate_series(0, 11) g
  ),
  timeline as (
    select w.week_start,
           count(lb.lot_id)::int as lots,
           coalesce(sum(lb.balance), 0)::int as units,
           coalesce(sum(lb.balance * lb.unit_cost), 0) as value
    from weeks w
    left join lb on lb.expires_on >= w.week_start and lb.expires_on < w.week_start + 7 and lb.days >= 0
    group by w.week_start
  ),
  last_sale as (
    select product_id, max(occurred_at) as at from public.stock_movements where type = 'sale' group by product_id
  ),
  first_entry as (
    select product_id, min(occurred_at) as at from public.stock_movements where type = 'entry' group by product_id
  ),
  idle as (
    select ps.product_id, ps.name as product_name,
           (p_today - (coalesce(ls.at, fe.at) at time zone 'America/Bahia')::date)::int as days_without_sale,
           ps.sellable_balance as balance,
           (select coalesce(sum(lb.balance * lb.unit_cost), 0) from lb
             where lb.product_id = ps.product_id and lb.days >= 0) as value
    from ps
    left join last_sale ls on ls.product_id = ps.product_id
    left join first_entry fe on fe.product_id = ps.product_id
    where ps.active and ps.sellable_balance > 0 and coalesce(ls.at, fe.at) is not null
    order by days_without_sale desc, value desc
    limit 10
  )
  select jsonb_build_object(
    'stock_value',        (select coalesce(sum(balance * unit_cost), 0) from lb),
    'expiring_30',        (select count(*) from lb where days between 0 and 30),
    'expiring_60',        (select count(*) from lb where days between 0 and 60),
    'expiring_90',        (select count(*) from lb where days between 0 and 90),
    'losses_month_value', (select value from month_losses),
    'stockouts',          (select count(*) from ps where active and min_stock > 0 and sellable_balance = 0),
    'expiry_timeline',    (select coalesce(jsonb_agg(jsonb_build_object(
                              'week_start', week_start, 'lots', lots, 'units', units, 'value', value)
                              order by week_start), '[]'::jsonb) from timeline),
    'action_today', jsonb_build_object(
      'expired_to_remove',  (select count(*) from lb where days < 0),
      'below_min',          (select count(*) from ps where active and sellable_balance > 0 and sellable_balance < min_stock),
      'controlled_pending', (select count(*) from public.dispensations where status = 'pending')
    ),
    'top_idle', (select coalesce(jsonb_agg(to_jsonb(idle)), '[]'::jsonb) from idle)
  )
$$;

grant execute on function
  public.record_inventory_count(uuid, uuid, integer),
  public.close_inventory(uuid),
  public.register_sale(jsonb),
  public.confirm_nfe_import(uuid, jsonb),
  public.dashboard_summary(date)
to authenticated;
