-- =====================================================================
-- register_entry: cria ou reaproveita o lote e lança o movimento 'entry' na MESMA transação.
-- Regra: mesmo produto + número de lote com validade (ou fabricação informada) diferente → rejeita (P0001).
-- security invoker: RLS de lots e stock_movements se aplica ao usuário.
-- Retorno: {"lot": <lots row>, "movement": <stock_movements row>, "lot_created": bool}
-- =====================================================================

create or replace function public.register_entry(
  p_product_id      uuid,
  p_lot_number      text,
  p_expires_on      date,
  p_quantity        integer,
  p_reason          text,
  p_manufactured_on date default null,
  p_unit_cost       numeric default null,
  p_supplier_id     uuid default null,
  p_invoice_number  text default null,
  p_nfe_import_id   uuid default null
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_lot      public.lots;
  v_mov      public.stock_movements;
  v_created  boolean := false;
  v_number   text := upper(trim(p_lot_number));
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantidade de entrada deve ser maior que zero.' using errcode = 'P0001';
  end if;
  if v_number is null or v_number = '' then
    raise exception 'Informe o número do lote.' using errcode = 'P0001';
  end if;

  insert into public.lots (product_id, lot_number, manufactured_on, expires_on, supplier_id,
                           nfe_import_id, invoice_number, unit_cost)
  values (p_product_id, v_number, p_manufactured_on, p_expires_on, p_supplier_id,
          p_nfe_import_id, p_invoice_number, p_unit_cost)
  on conflict (product_id, lot_number) do nothing
  returning * into v_lot;

  if v_lot.id is not null then
    v_created := true;
  else
    select * into v_lot from public.lots where product_id = p_product_id and lot_number = v_number;
    if v_lot.id is null then
      raise exception 'Lote não encontrado.' using errcode = 'P0001';
    end if;
    if v_lot.expires_on <> p_expires_on then
      raise exception 'O lote % já existe com validade %; a validade informada (%) é diferente.',
        v_number, to_char(v_lot.expires_on, 'DD/MM/YYYY'), to_char(p_expires_on, 'DD/MM/YYYY')
        using errcode = 'P0001';
    end if;
    if p_manufactured_on is not null and v_lot.manufactured_on is not null
       and v_lot.manufactured_on <> p_manufactured_on then
      raise exception 'O lote % já existe com fabricação %; a fabricação informada (%) é diferente.',
        v_number, to_char(v_lot.manufactured_on, 'DD/MM/YYYY'), to_char(p_manufactured_on, 'DD/MM/YYYY')
        using errcode = 'P0001';
    end if;
  end if;

  insert into public.stock_movements (lot_id, product_id, type, quantity, reason, nfe_import_id)
  values (v_lot.id, p_product_id, 'entry', p_quantity, p_reason, p_nfe_import_id)
  returning * into v_mov;

  return jsonb_build_object('lot', to_jsonb(v_lot), 'movement', to_jsonb(v_mov), 'lot_created', v_created);
end $$;

revoke all on function public.register_entry(uuid, text, date, integer, text, date, numeric, uuid, text, uuid) from public, anon;
grant execute on function public.register_entry(uuid, text, date, integer, text, date, numeric, uuid, text, uuid) to authenticated;
