-- =====================================================================
-- Views de leitura para paginação/ordenação/filtro no servidor (PostgREST .range/.order/.ilike + count).
-- security_invoker: o RLS das tabelas base vale para o usuário. Dono: Maestro.
-- =====================================================================

-- Lotes & Validade (contrato LotRow)
create view public.v_lot_rows with (security_invoker = true) as
  select lb.lot_id,
         lb.product_id,
         lb.lot_number,
         lb.expires_on,
         lb.balance,
         lb.expiry_status,
         p.name                                         as product_name,
         p.ean                                          as product_ean,
         p.classification,
         (lb.expires_on - public.app_today())::integer  as days_to_expiry,
         nullif(concat_ws(' / ', p.location_aisle, p.location_shelf), '') as location,
         p.active                                       as product_active,
         lower(concat_ws(' ', lb.lot_number, p.name, p.ean, p.active_ingredient)) as search_text
  from public.lot_balances lb
  join public.products p on p.id = lb.product_id;

-- Extrato de movimentações (contrato MovementRow)
create view public.v_movement_rows with (security_invoker = true) as
  select m.*,
         l.lot_number,
         p.name                                         as product_name,
         coalesce(u.full_name, '')                      as user_name,
         lower(concat_ws(' ', l.lot_number, p.name, p.ean, u.full_name, m.reason)) as search_text
  from public.stock_movements m
  join public.lots l on l.id = m.lot_id
  join public.products p on p.id = m.product_id
  left join public.profiles u on u.id = m.user_id;

grant select on public.v_lot_rows, public.v_movement_rows to authenticated;
