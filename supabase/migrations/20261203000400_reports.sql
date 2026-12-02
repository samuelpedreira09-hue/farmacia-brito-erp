-- =====================================================================
-- F3 — Relatórios (ADR-021). Funções só de leitura, security invoker (RLS vale). Dono: Maestro.
-- Períodos em datas locais (America/Bahia), intervalo fechado [p_from, p_to].
-- Vendas consideradas: sales.status = 'completed' (inclui as de dispensação). Canceladas ficam fora.
-- =====================================================================

-- Curva ABC por faturamento: A = até 80% acumulado, B = até 95%, C = resto.
create or replace function public.report_abc(p_from date, p_to date)
returns table (product_id uuid, product_name text, units integer, revenue numeric, share numeric, cumulative_share numeric, abc_class text)
language sql stable security invoker set search_path = public as $$
  with sold as (
    select si.product_id, sum(si.quantity)::integer as units, sum(si.quantity * si.unit_price) as revenue
    from public.sale_items si
    join public.sales s on s.id = si.sale_id
    where s.status = 'completed'
      and (s.completed_at at time zone 'America/Bahia')::date between p_from and p_to
    group by si.product_id
  ), tot as (select nullif(sum(revenue), 0) as t from sold),
  ranked as (
    select so.*, p.name,
           so.revenue / tot.t as share,
           sum(so.revenue) over (order by so.revenue desc, so.product_id rows unbounded preceding) / tot.t as cum
    from sold so cross join tot join public.products p on p.id = so.product_id
  )
  select product_id, name, units, round(revenue, 2), round(share, 6), round(cum, 6),
         case when cum - share < 0.80 then 'A' when cum - share < 0.95 then 'B' else 'C' end
  from ranked
  order by revenue desc, product_id
$$;

-- Giro e cobertura: giro = unidades vendidas no período ÷ saldo médio aproximado (saldo atual);
-- cobertura = saldo vendável ÷ venda média diária (dias). Produtos ativos.
create or replace function public.report_turnover(p_from date, p_to date)
returns table (product_id uuid, product_name text, units_sold integer, sellable_balance integer,
               avg_daily_sales numeric, coverage_days numeric, turnover numeric)
language sql stable security invoker set search_path = public as $$
  with sold as (
    select si.product_id, sum(si.quantity)::integer as units
    from public.sale_items si join public.sales s on s.id = si.sale_id
    where s.status = 'completed' and (s.completed_at at time zone 'America/Bahia')::date between p_from and p_to
    group by si.product_id
  )
  select p.id, p.name, coalesce(so.units, 0), ps.sellable_balance,
         round(coalesce(so.units, 0)::numeric / greatest(p_to - p_from + 1, 1), 4) as avg_daily,
         case when coalesce(so.units, 0) = 0 then null
              else round(ps.sellable_balance / (so.units::numeric / greatest(p_to - p_from + 1, 1)), 1) end,
         case when ps.sellable_balance = 0 then null else round(coalesce(so.units, 0)::numeric / ps.sellable_balance, 4) end
  from public.products p
  join public.product_stock ps on ps.product_id = p.id
  left join sold so on so.product_id = p.id
  where p.active
  order by coalesce(so.units, 0) desc, p.name
$$;

-- Perdas (perda/avaria + vencimento) no período, valorizadas pelo custo do lote (ou do cadastro)
create or replace function public.report_losses(p_from date, p_to date)
returns table (month date, product_id uuid, product_name text, type public.movement_type,
               loss_reason_code smallint, units integer, value numeric)
language sql stable security invoker set search_path = public as $$
  select date_trunc('month', (m.occurred_at at time zone 'America/Bahia'))::date as month,
         p.id, p.name, m.type, m.loss_reason_code,
         sum(-m.quantity)::integer as units,
         round(sum(-m.quantity * coalesce(l.unit_cost, p.cost_price)), 2) as value
  from public.stock_movements m
  join public.products p on p.id = m.product_id
  join public.lots l on l.id = m.lot_id
  where m.type in ('loss', 'expiry')
    and (m.occurred_at at time zone 'America/Bahia')::date between p_from and p_to
  group by 1, 2, 3, 4, 5
  order by 1 desc, value desc
$$;

-- Sugestão de compra: base = venda média diária dos últimos p_history_days (padrão 90);
-- sugerido = max(0, ceil(min_stock + média × p_cover_days − saldo vendável)). Só produtos ativos.
-- Fornecedor sugerido = o do lote mais recente do produto.
create or replace function public.report_purchase_suggestion(p_cover_days integer default 30, p_history_days integer default 90)
returns table (product_id uuid, product_name text, sellable_balance integer, min_stock integer,
               avg_daily_sales numeric, suggested_quantity integer, last_unit_cost numeric,
               supplier_id uuid, supplier_name text)
language sql stable security invoker set search_path = public as $$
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
  order by c.suggested desc, c.name
$$;

grant execute on function
  public.report_abc(date, date),
  public.report_turnover(date, date),
  public.report_losses(date, date),
  public.report_purchase_suggestion(integer, integer)
to authenticated;
