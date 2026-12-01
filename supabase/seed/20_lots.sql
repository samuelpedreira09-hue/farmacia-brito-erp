-- Seed de lotes e carga inicial de estoque (ambiente local/teste).
-- 1 a 3 lotes por produto; validades: ~5% vencidos, 10% críticos, 15% atenção, 70% ok.
-- Cada lote recebe uma entrada (5 a 120 unidades) registrada pelo estoquista do seed.
-- Referencia produtos por EAN (sem UUID fixo) e usuário fixo de 00_users.sql.

with product_rank as (
  select id, ean, cost_price, row_number() over (order by ean) as p_rank
  from public.products
),
lot_plan as (
  select
    p.id as product_id,
    p.cost_price,
    g.seq,
    row_number() over (order by p.ean, g.seq) as lot_rank
  from product_rank p
  cross join lateral generate_series(1, 1 + (p.p_rank % 3)) as g(seq)
),
supplier_rank as (
  select id, (row_number() over (order by cnpj) - 1) as s_idx
  from public.suppliers
),
lot_rows as (
  select
    lp.product_id,
    'LT' || lpad(lp.lot_rank::text, 5, '0') as lot_number,
    current_date + (case
      when lp.lot_rank % 20 = 0 then -(1 + lp.lot_rank % 9)
      when lp.lot_rank % 20 in (1, 2) then lp.lot_rank % 31
      when lp.lot_rank % 20 in (3, 4, 5) then 31 + lp.lot_rank % 60
      else 91 + lp.lot_rank % 630
    end)::int as expires_on,
    round(lp.cost_price * (0.85 + (lp.lot_rank % 10) * 0.02), 4) as unit_cost,
    lp.lot_rank
  from lot_plan lp
)
insert into public.lots (product_id, lot_number, manufactured_on, expires_on, supplier_id, invoice_number, unit_cost, created_by)
select
  r.product_id,
  r.lot_number,
  r.expires_on - 720,
  r.expires_on,
  s.id,
  'NF-SEED-' || lpad(((r.lot_rank - 1) / 10 + 1)::text, 4, '0'),
  r.unit_cost,
  '00000000-0000-4000-8000-000000000004'
from lot_rows r
join supplier_rank s on s.s_idx = r.lot_rank % 10
order by r.lot_rank;

insert into public.stock_movements (lot_id, product_id, type, quantity, reason, user_id)
select
  l.id,
  l.product_id,
  'entry',
  5 + (row_number() over (order by l.id)) % 116,
  'Carga inicial (seed)',
  '00000000-0000-4000-8000-000000000004'
from public.lots l;
