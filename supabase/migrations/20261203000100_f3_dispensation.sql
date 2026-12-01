-- =====================================================================
-- F3 — Dispensação de controlados, antimicrobianos e GLP-1 (ADR-019). Dono: Maestro.
-- Fluxo: create_dispensation (balconista/RT/admin; pendente, sem mexer no estoque)
--        → finalize_dispensation (SÓ RT; baixa estoque por lote, cria a venda, finaliza) | cancel_dispensation.
-- Regras de receita (simplificação documentada; revisar com o RT):
--   lista A1/A2/A3           → notification_a  (validade 30 dias)
--   lista B1/B2              → notification_b  (validade 30 dias)
--   lista C1..C5, D1/D2      → special_control (validade 30 dias)
--   antimicrobial            → antimicrobial ou special_control (validade 10 dias, RDC 471/2021)
--   glp1                     → special_control ou common (receita retida; validade 30 dias)
--   Listas A e B exigem documento do paciente (SNGPC).
-- =====================================================================

create or replace function public.required_prescription_kinds(p_class public.product_class, p_list public.controlled_list)
returns public.prescription_kind[]
language sql immutable set search_path = public as $$
  select case
    when p_class = 'controlled' and p_list in ('A1', 'A2', 'A3') then array['notification_a']::public.prescription_kind[]
    when p_class = 'controlled' and p_list in ('B1', 'B2') then array['notification_b']::public.prescription_kind[]
    when p_class = 'controlled' then array['special_control']::public.prescription_kind[]
    when p_class = 'antimicrobial' then array['antimicrobial', 'special_control']::public.prescription_kind[]
    when p_class = 'glp1' then array['special_control', 'common']::public.prescription_kind[]
    else null
  end
$$;

create or replace function public.prescription_validity_days(p_kind public.prescription_kind)
returns integer
language sql immutable set search_path = public as $$
  select case p_kind when 'antimicrobial' then 10 else 30 end
$$;

-- ---------------------------------------------------------------------
-- create_dispensation
-- p_prescription: campos de public.prescriptions (kind, prescriber_*, patient_*, buyer_*, prescribed_on,
--                 notification_number, is_electronic, sncr_reference)
-- p_lines: [{ "product_id": uuid, "quantity": int, "allocations": [{ "lot_id": uuid, "quantity": int }] }]
-- ---------------------------------------------------------------------
create or replace function public.create_dispensation(p_prescription jsonb, p_lines jsonb)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_presc    public.prescriptions;
  v_disp     public.dispensations;
  v_line     jsonb;
  v_alloc    jsonb;
  v_product  public.products;
  v_kinds    public.prescription_kind[];
  v_qty      integer;
  v_sum      integer;
  v_lot      public.lots;
  v_items    jsonb := '[]'::jsonb;
  v_item     public.dispensation_items;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'A dispensação precisa de ao menos um item.' using errcode = 'P0001';
  end if;

  insert into public.prescriptions (kind, prescriber_name, prescriber_council, prescriber_number, prescriber_uf,
                                    patient_name, patient_document, patient_birth_date, patient_sex,
                                    buyer_name, buyer_document, prescribed_on, notification_number,
                                    is_electronic, sncr_reference)
  values ((p_prescription ->> 'kind')::public.prescription_kind, p_prescription ->> 'prescriber_name',
          (p_prescription ->> 'prescriber_council')::public.prescriber_council, p_prescription ->> 'prescriber_number',
          upper(p_prescription ->> 'prescriber_uf'), p_prescription ->> 'patient_name',
          nullif(p_prescription ->> 'patient_document', ''), (p_prescription ->> 'patient_birth_date')::date,
          nullif(p_prescription ->> 'patient_sex', ''), nullif(p_prescription ->> 'buyer_name', ''),
          nullif(p_prescription ->> 'buyer_document', ''), (p_prescription ->> 'prescribed_on')::date,
          nullif(p_prescription ->> 'notification_number', ''),
          coalesce((p_prescription ->> 'is_electronic')::boolean, false), nullif(p_prescription ->> 'sncr_reference', ''))
  returning * into v_presc;

  if v_presc.prescribed_on > public.app_today() then
    raise exception 'A data da receita não pode ser futura.' using errcode = 'P0001';
  end if;
  if public.app_today() - v_presc.prescribed_on > public.prescription_validity_days(v_presc.kind) then
    raise exception 'Receita vencida: emitida em %, validade de % dias.',
      to_char(v_presc.prescribed_on, 'DD/MM/YYYY'), public.prescription_validity_days(v_presc.kind) using errcode = 'P0001';
  end if;

  insert into public.dispensations (prescription_id) values (v_presc.id) returning * into v_disp;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    select * into v_product from public.products where id = (v_line ->> 'product_id')::uuid;
    if v_product.id is null or not v_product.active then
      raise exception 'Produto não encontrado ou inativo.' using errcode = 'P0001';
    end if;
    v_kinds := public.required_prescription_kinds(v_product.classification, v_product.controlled_list);
    if v_kinds is null then
      raise exception '% não exige receita retida: venda pelo Balcão.', v_product.name using errcode = 'P0001';
    end if;
    if not (v_presc.kind = any (v_kinds)) then
      raise exception 'Tipo de receita incompatível com % (%).', v_product.name,
        coalesce(v_product.controlled_list::text, v_product.classification::text) using errcode = 'P0001';
    end if;
    if v_product.classification = 'controlled' and v_product.controlled_list in ('A1','A2','A3','B1','B2')
       and (v_presc.patient_document is null or v_presc.notification_number is null) then
      raise exception 'Listas A e B exigem documento do paciente e número da notificação.' using errcode = 'P0001';
    end if;

    v_qty := (v_line ->> 'quantity')::integer;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Quantidade inválida para %.', v_product.name using errcode = 'P0001';
    end if;
    select coalesce(sum((a ->> 'quantity')::integer), 0) into v_sum
      from jsonb_array_elements(coalesce(v_line -> 'allocations', '[]'::jsonb)) a;
    if v_sum <> v_qty then
      raise exception 'Alocação por lote de % não fecha com a quantidade.', v_product.name using errcode = 'P0001';
    end if;

    for v_alloc in select * from jsonb_array_elements(v_line -> 'allocations') loop
      select * into v_lot from public.lots where id = (v_alloc ->> 'lot_id')::uuid;
      if v_lot.id is null or v_lot.product_id <> v_product.id then
        raise exception 'Lote inválido para %.', v_product.name using errcode = 'P0001';
      end if;
      if v_lot.expires_on < public.app_today() then
        raise exception 'Lote % vencido: bloqueado.', v_lot.lot_number using errcode = 'P0002';
      end if;
      insert into public.dispensation_items (dispensation_id, product_id, lot_id, quantity)
      values (v_disp.id, v_product.id, v_lot.id, (v_alloc ->> 'quantity')::integer)
      returning * into v_item;
      v_items := v_items || to_jsonb(v_item);
    end loop;
  end loop;

  return jsonb_build_object('prescription', to_jsonb(v_presc), 'dispensation', to_jsonb(v_disp), 'items', v_items);
end $$;

-- ---------------------------------------------------------------------
-- finalize_dispensation — SÓ farmacêutico RT. Baixa por lote (trigger revalida saldo/vencimento),
-- cria a venda (preço do cadastro) e finaliza (o trigger dispensations_guard grava finalized_by/at).
-- ---------------------------------------------------------------------
create or replace function public.finalize_dispensation(p_dispensation_id uuid)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_disp   public.dispensations;
  v_sale   public.sales;
  it       record;
  v_total  numeric(14, 2) := 0;
  v_movs   jsonb := '[]'::jsonb;
  v_mov    public.stock_movements;
begin
  if not public.has_role('pharmacist') then
    raise exception 'Somente o farmacêutico RT pode finalizar a dispensação.' using errcode = 'P0003';
  end if;
  select * into v_disp from public.dispensations where id = p_dispensation_id;
  if v_disp.id is null then
    raise exception 'Dispensação não encontrada.' using errcode = 'P0001';
  end if;
  if v_disp.status <> 'pending' then
    raise exception 'Esta dispensação não está pendente.' using errcode = 'P0001';
  end if;
  perform 1 from public.dispensations where id = p_dispensation_id and status = 'pending' for update;
  if not found then
    raise exception 'Esta dispensação não está pendente.' using errcode = 'P0001';
  end if;

  insert into public.sales (status) values ('open') returning * into v_sale;

  for it in
    select di.product_id, sum(di.quantity)::integer as qty, p.sale_price
    from public.dispensation_items di join public.products p on p.id = di.product_id
    where di.dispensation_id = p_dispensation_id
    group by di.product_id, p.sale_price
  loop
    insert into public.sale_items (sale_id, product_id, quantity, unit_price) values (v_sale.id, it.product_id, it.qty, it.sale_price);
    v_total := v_total + it.qty * it.sale_price;
  end loop;

  for it in select * from public.dispensation_items where dispensation_id = p_dispensation_id order by id loop
    insert into public.stock_movements (lot_id, product_id, type, quantity, reason, sale_id, dispensation_id)
    values (it.lot_id, it.product_id, 'sale', -it.quantity, 'Dispensação com receita', v_sale.id, p_dispensation_id)
    returning * into v_mov;
    v_movs := v_movs || to_jsonb(v_mov);
  end loop;

  update public.sales set status = 'completed', completed_at = now(), total_amount = v_total
   where id = v_sale.id returning * into v_sale;
  update public.dispensations set status = 'finalized', sale_id = v_sale.id
   where id = p_dispensation_id returning * into v_disp;

  return jsonb_build_object('dispensation', to_jsonb(v_disp), 'sale', to_jsonb(v_sale), 'movements', v_movs);
end $$;

-- ---------------------------------------------------------------------
-- cancel_dispensation — só pendente; não mexe no estoque (nada foi baixado ainda)
-- ---------------------------------------------------------------------
create or replace function public.cancel_dispensation(p_dispensation_id uuid)
returns public.dispensations
language plpgsql security invoker set search_path = public as $$
declare
  v_disp public.dispensations;
begin
  update public.dispensations set status = 'cancelled'
   where id = p_dispensation_id and status = 'pending'
   returning * into v_disp;
  if v_disp.id is null then
    raise exception 'Só é possível cancelar uma dispensação pendente.' using errcode = 'P0001';
  end if;
  return v_disp;
end $$;

-- Escrituração (base do SNGPC na F3): movimentos de controlados e antimicrobianos com receita e lote
create view public.v_controlled_ledger with (security_invoker = true) as
  select m.id as movement_id, m.occurred_at, m.type, m.quantity,
         p.id as product_id, p.name as product_name, p.anvisa_registry, p.classification, p.controlled_list,
         l.lot_number, l.expires_on, l.nfe_import_id, l.invoice_number,
         d.id as dispensation_id, pr.kind as prescription_kind, pr.notification_number,
         pr.prescriber_name, pr.prescriber_council, pr.prescriber_number, pr.prescriber_uf,
         pr.patient_name, pr.patient_document, pr.prescribed_on, d.finalized_by, d.sngpc_exported_at
  from public.stock_movements m
  join public.products p on p.id = m.product_id
  join public.lots l on l.id = m.lot_id
  left join public.dispensations d on d.id = m.dispensation_id
  left join public.prescriptions pr on pr.id = d.prescription_id
  where p.classification in ('controlled', 'antimicrobial');

grant select on public.v_controlled_ledger to authenticated;
grant execute on function
  public.required_prescription_kinds(public.product_class, public.controlled_list),
  public.prescription_validity_days(public.prescription_kind),
  public.create_dispensation(jsonb, jsonb),
  public.finalize_dispensation(uuid),
  public.cancel_dispensation(uuid)
to authenticated;
