-- =====================================================================
-- Decisões do usuário (01/12/2026, ADR-018):
--  1) NF-e: usar a quantidade tributável. O item guarda quantidade/custo COMERCIAIS e o fator
--     units_per_package (sugerido pelo parser a partir de qTrib/qCom; corrigível na conferência).
--     Entrada = quantity × fator unidades; custo unitário do lote = unit_cost ÷ fator.
--  2) GLP-1 bloqueado no Balcão (retenção de receita, ANVISA) — vai para o fluxo de receita/dispensação.
-- Dono: Maestro.
-- =====================================================================

alter table public.nfe_import_items
  add column units_per_package integer not null default 1 check (units_per_package between 1 and 10000);

-- ---------------------------------------------------------------------
-- create_nfe_draft: aceita units_per_package por item (default 1)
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
                                         unit_cost, lot_number, manufactured_on, expires_on, anvisa_registry, pmc,
                                         units_per_package)
    select v_nfe.id, (i ->> 'item_number')::integer, i ->> 'supplier_code', i ->> 'description',
           nullif(i ->> 'ean', ''), nullif(i ->> 'ncm', ''), (i ->> 'quantity')::integer,
           (i ->> 'unit_cost')::numeric, nullif(i ->> 'lot_number', ''), (i ->> 'manufactured_on')::date,
           (i ->> 'expires_on')::date, nullif(i ->> 'anvisa_registry', ''), (i ->> 'pmc')::numeric,
           coalesce((i ->> 'units_per_package')::integer, 1)
    from jsonb_array_elements(p_items) i
    returning *
  )
  select coalesce(jsonb_agg(to_jsonb(ins) order by item_number), '[]'::jsonb) into v_items from ins;

  return jsonb_build_object('import', to_jsonb(v_nfe), 'items', v_items);
end $$;

-- ---------------------------------------------------------------------
-- confirm_nfe_import: decisão pode corrigir units_per_package; entrada em UNIDADES
-- ---------------------------------------------------------------------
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
  v_factor    integer;
  v_entries   jsonb := '[]'::jsonb;
  v_created   jsonb := '[]'::jsonb;
  v_total     integer;
  v_decided   integer;
begin
  select * into v_nfe from public.nfe_imports where id = p_import_id;  -- sem FOR UPDATE (RLS de UPDATE)
  if v_nfe.id is null then
    raise exception 'Importação de NF-e não encontrada.' using errcode = 'P0001';
  end if;
  if v_nfe.status <> 'draft' then
    raise exception 'Esta NF-e já foi confirmada ou cancelada.' using errcode = 'P0001';
  end if;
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
    v_factor := coalesce((v_dec ->> 'units_per_package')::integer, v_item.units_per_package);
    if v_factor < 1 or v_factor > 10000 then
      raise exception 'Item %: unidades por embalagem deve ficar entre 1 e 10000.', v_item.item_number using errcode = 'P0001';
    end if;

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
              round(v_item.unit_cost / v_factor, 4), coalesce((v_np ->> 'sale_price')::numeric, 0), (v_np ->> 'pmc')::numeric,
              (v_np ->> 'manufacturer_id')::uuid, coalesce((v_np ->> 'min_stock')::integer, 0))
      returning id into v_product;
      v_created := v_created || to_jsonb(v_product);
    end if;

    update public.nfe_import_items set matched_product_id = v_product, units_per_package = v_factor where id = v_item.id;

    v_entries := v_entries || public.register_entry(
      v_product,
      v_dec ->> 'lot_number',
      (v_dec ->> 'expires_on')::date,
      v_item.quantity * v_factor,
      'NF-e ' || v_nfe.number || '/' || v_nfe.series,
      (v_dec ->> 'manufactured_on')::date,
      round(v_item.unit_cost / v_factor, 4),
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
-- register_sale: GLP-1 também exige receita (bloqueado no Balcão)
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
    if v_product.classification in ('controlled', 'antimicrobial', 'glp1') then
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
