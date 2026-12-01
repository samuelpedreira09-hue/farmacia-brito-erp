-- =====================================================================
-- F2 — pedidos do T2: v_product_rows, create_nfe_draft, cancel_sale (ADR-017). Dono: Maestro.
-- =====================================================================

-- Cadastro de produtos paginável (contrato ProductRow + manufacturer_id + search_text)
create view public.v_product_rows with (security_invoker = true) as
  select p.id,
         p.ean,
         p.name,
         p.active_ingredient,
         p.presentation,
         p.classification,
         p.controlled_list,
         p.sale_price,
         p.pmc,
         p.min_stock,
         p.active,
         p.manufacturer_id,
         m.name                                               as manufacturer_name,
         nullif(concat_ws(' / ', p.location_aisle, p.location_shelf), '') as location,
         s.total_balance,
         s.sellable_balance,
         s.next_expiry,
         s.below_min,
         public.search_normalize(concat_ws(' ', p.name, p.active_ingredient, p.ean, m.name)) as search_text
  from public.products p
  join public.product_stock s on s.product_id = p.id
  left join public.manufacturers m on m.id = p.manufacturer_id;

grant select on public.v_product_rows to authenticated;

-- ---------------------------------------------------------------------
-- Rascunho de NF-e (cabeçalho + itens numa transação)
-- p_import: {access_key, number, series, issued_at, supplier_cnpj, total_amount, parsed}
-- p_items:  [{item_number, supplier_code, description, ean, ncm, quantity, unit_cost,
--             lot_number, manufactured_on, expires_on, anvisa_registry, pmc}]
-- item_number é sequencial no rascunho (um det com N rastros vira N itens); o nItem original
-- fica em parsed. supplier_id é resolvido pelo CNPJ (null = fornecedor novo, criado na confirmação).
-- Chave duplicada → 23505 (CONFLICT).
-- ---------------------------------------------------------------------
create or replace function public.create_nfe_draft(p_import jsonb, p_items jsonb)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_nfe   public.nfe_imports;
  v_items jsonb;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'NF-e sem itens.' using errcode = 'P0001';
  end if;

  insert into public.nfe_imports (access_key, number, series, issued_at, supplier_cnpj, supplier_id, total_amount, parsed)
  values (p_import ->> 'access_key', p_import ->> 'number', p_import ->> 'series', (p_import ->> 'issued_at')::timestamptz,
          p_import ->> 'supplier_cnpj',
          (select id from public.suppliers where cnpj = p_import ->> 'supplier_cnpj'),
          coalesce((p_import ->> 'total_amount')::numeric, 0), coalesce(p_import -> 'parsed', '{}'::jsonb))
  returning * into v_nfe;

  with ins as (
    insert into public.nfe_import_items (nfe_import_id, item_number, supplier_code, description, ean, ncm, quantity,
                                         unit_cost, lot_number, manufactured_on, expires_on, anvisa_registry, pmc)
    select v_nfe.id, (i ->> 'item_number')::integer, i ->> 'supplier_code', i ->> 'description',
           nullif(i ->> 'ean', ''), nullif(i ->> 'ncm', ''), (i ->> 'quantity')::integer,
           (i ->> 'unit_cost')::numeric, nullif(i ->> 'lot_number', ''), (i ->> 'manufactured_on')::date,
           (i ->> 'expires_on')::date, nullif(i ->> 'anvisa_registry', ''), (i ->> 'pmc')::numeric
    from jsonb_array_elements(p_items) i
    returning *
  )
  select coalesce(jsonb_agg(to_jsonb(ins) order by item_number), '[]'::jsonb) into v_items from ins;

  return jsonb_build_object('import', to_jsonb(v_nfe), 'items', v_items);
end $$;

-- ---------------------------------------------------------------------
-- Cancelamento de venda: só no mesmo dia (America/Bahia) e só o vendedor ou admin.
-- Estorna cada movimento da venda (reverses_movement_id) e marca cancelled. Atômico.
-- ---------------------------------------------------------------------
create or replace function public.cancel_sale(p_sale_id uuid, p_reason text)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_sale  public.sales;
  m       public.stock_movements;
  r       public.stock_movements;
  v_revs  jsonb := '[]'::jsonb;
begin
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'Informe o motivo do cancelamento.' using errcode = 'P0001';
  end if;
  select * into v_sale from public.sales where id = p_sale_id;
  if v_sale.id is null then
    raise exception 'Venda não encontrada.' using errcode = 'P0001';
  end if;
  if v_sale.status <> 'completed' then
    raise exception 'Só é possível cancelar uma venda concluída.' using errcode = 'P0001';
  end if;
  if (v_sale.completed_at at time zone 'America/Bahia')::date <> public.app_today() then
    raise exception 'Venda de outro dia não pode ser cancelada no balcão; faça uma devolução.' using errcode = 'P0001';
  end if;
  if v_sale.sold_by <> (select auth.uid()) and not public.has_role('admin') then
    raise exception 'Só quem fez a venda ou o gerente pode cancelá-la.' using errcode = 'P0003';
  end if;

  for m in
    select * from public.stock_movements s
    where s.sale_id = p_sale_id and s.type = 'sale' and s.reverses_movement_id is null
      and not exists (select 1 from public.stock_movements x where x.reverses_movement_id = s.id)
    order by s.id
  loop
    insert into public.stock_movements (lot_id, product_id, type, quantity, reason, sale_id, reverses_movement_id)
    values (m.lot_id, m.product_id, 'sale', -m.quantity, 'Cancelamento: ' || trim(p_reason), p_sale_id, m.id)
    returning * into r;
    v_revs := v_revs || to_jsonb(r);
  end loop;

  update public.sales
     set status = 'cancelled', cancelled_at = now(), cancel_reason = trim(p_reason)
   where id = p_sale_id
   returning * into v_sale;

  return jsonb_build_object('sale', to_jsonb(v_sale), 'reversals', v_revs);
end $$;

grant execute on function public.create_nfe_draft(jsonb, jsonb), public.cancel_sale(uuid, text) to authenticated;
