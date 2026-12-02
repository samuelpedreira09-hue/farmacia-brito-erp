-- =====================================================================
-- Data da NF na entrada manual (achado do T2 na F3-T2-05; ADR-023). Dono: Maestro.
-- O SNGPC exige dataNotaFiscal; antes ela só existia para NF-e importada.
-- =====================================================================
alter table public.lots add column invoice_date date;

-- register_entry: NOVA sobrecarga com p_invoice_date OBRIGATÓRIO (sem DROP: operação não destrutiva).
-- Chamada nomeada sem p_invoice_date → versão antiga; com p_invoice_date → esta. Posicional (uuid primeiro) → sempre a antiga.

create or replace function public.register_entry(
  p_invoice_date    date,  -- PRIMEIRO: chamada posicional antiga (uuid primeiro) nunca casa com esta versão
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
                           nfe_import_id, invoice_number, unit_cost, invoice_date)
  values (p_product_id, v_number, p_manufactured_on, p_expires_on, p_supplier_id,
          p_nfe_import_id, p_invoice_number, p_unit_cost, p_invoice_date)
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

revoke all on function public.register_entry(date, uuid, text, date, integer, text, date, numeric, uuid, text, uuid) from public, anon;
grant execute on function public.register_entry(date, uuid, text, date, integer, text, date, numeric, uuid, text, uuid) to authenticated;

-- A view do SNGPC usa a data da NF-e importada ou, na falta, a data informada na entrada manual
create or replace view public.v_sngpc_movements with (security_invoker = true) as
  select m.id as movement_id, m.occurred_at, (m.occurred_at at time zone 'America/Bahia')::date as occurred_on,
         m.type, abs(m.quantity) as quantity, m.reverses_movement_id, m.loss_reason_code,
         p.id as product_id, p.name as product_name, p.anvisa_registry, p.classification, p.controlled_list, p.sngpc_unit,
         l.lot_number,
         coalesce(n.number, l.invoice_number) as invoice_number,
         n.issued_at as invoice_issued_at,
         coalesce(s.cnpj, n.supplier_cnpj) as supplier_cnpj,
         d.id as dispensation_id, di.prolonged_use,
         pr.kind as prescription_kind, pr.notification_number, pr.prescribed_on, pr.usage,
         pr.prescriber_name, pr.prescriber_council, pr.prescriber_number, pr.prescriber_uf,
         pr.patient_name, pr.patient_age, pr.patient_age_unit, pr.patient_sex,
         pr.buyer_name, pr.buyer_document, pr.buyer_document_type, pr.buyer_document_issuer, pr.buyer_document_uf,
         -- data da NF no fuso da farmácia: NF-e importada ou a informada na entrada manual (coluna nova no fim)
         coalesce((n.issued_at at time zone 'America/Bahia')::date, l.invoice_date) as invoice_issued_on
  from public.stock_movements m
  join public.products p on p.id = m.product_id
  join public.lots l on l.id = m.lot_id
  left join public.nfe_imports n on n.id = coalesce(m.nfe_import_id, l.nfe_import_id)
  left join public.suppliers s on s.id = coalesce(n.supplier_id, l.supplier_id)
  left join public.dispensations d on d.id = m.dispensation_id
  left join lateral (
    select bool_or(x.prolonged_use) as prolonged_use from public.dispensation_items x
    where x.dispensation_id = d.id and x.lot_id = m.lot_id
  ) di on true
  left join public.prescriptions pr on pr.id = d.prescription_id
  where p.classification in ('controlled', 'antimicrobial');
