-- =====================================================================
-- Modelo para o SNGPC (ADR-020, decidido pelo Maestro na ausência do usuário em 02/12/2026; revisável).
-- 1) Controlado e antimicrobiano: estoque contado na EMBALAGEM (caixa/frasco), como o SNGPC escritura.
-- 2) Receita: uso (humano/veterinário), documento do comprador (tipo/órgão/UF), idade do paciente.
-- 3) Enums: Notificação de Receita Especial (código 3) e conselho RMS (substitui OTHER).
-- 4) Perda: motivo oficial (st_TipoMotivoPerda 1..9).
-- Dono: Maestro.
-- =====================================================================

-- ---------- enums ----------

create type public.sngpc_unit as enum ('box', 'bottle');            -- 1 Caixas · 2 Frascos
create type public.medication_usage as enum ('human', 'veterinary'); -- 1 Humano · 2 Veterinário

-- ---------- produto ----------
alter table public.products add column sngpc_unit public.sngpc_unit;
update public.products set sngpc_unit = 'box' where classification in ('controlled', 'antimicrobial') and sngpc_unit is null;
alter table public.products
  add constraint sngpc_unit_required check (classification not in ('controlled', 'antimicrobial') or sngpc_unit is not null);

-- ---------- receita ----------
alter table public.prescriptions
  add column usage public.medication_usage not null default 'human',
  add column patient_age integer check (patient_age between 0 and 150),
  add column patient_age_unit text check (patient_age_unit in ('years', 'months')),
  add column buyer_document_type text check (buyer_document_type in ('rg', 'cpf', 'cnh', 'passport', 'professional_id', 'other')),
  -- valor semântico; o código numérico do SNGPC (st_TipoDocumento) é mapeado na geração do XML (XSD oficial pendente)
  add column buyer_document_issuer text,        -- órgão expedidor, ex.: SSP
  add column buyer_document_uf char(2),
  add constraint patient_age_pair check ((patient_age is null) = (patient_age_unit is null));

-- ---------- itens da dispensação ----------
alter table public.dispensation_items add column prolonged_use boolean;  -- só antimicrobiano (S/N)

-- ---------- perda ----------
alter table public.stock_movements
  add column loss_reason_code smallint check (loss_reason_code between 1 and 9);
-- st_TipoMotivoPerda: 1 Furto/Roubo · 2 Avaria · 3 Vencimento · 4 Apreensão/Recolhimento pela Visa ·
-- 5 Perda no processo · 6 Coleta p/ controle de qualidade · 7 Exclusão da Portaria 344 · 8 Desvio de qualidade ·
-- 9 Recolhimento do fabricante. Baixa por vencimento ('expiry') = 3 implícito.

-- Perda de controlado/antimicrobiano exige motivo oficial
create or replace function public.stock_movements_loss_reason_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.type = 'loss' and new.reverses_movement_id is null and new.loss_reason_code is null
     and exists (select 1 from public.products p where p.id = new.product_id and p.classification in ('controlled', 'antimicrobial')) then
    raise exception 'Perda de controlado/antimicrobiano exige o motivo oficial (SNGPC).' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger stock_movements_loss_reason_guard before insert on public.stock_movements
  for each row execute function public.stock_movements_loss_reason_guard();

-- register_movements passa a aceitar loss_reason_code
create or replace function public.register_movements(p_movements jsonb)
returns setof public.stock_movements
language plpgsql security invoker set search_path = public as $$
declare
  m jsonb;
  r public.stock_movements;
begin
  if jsonb_typeof(p_movements) <> 'array' or jsonb_array_length(p_movements) = 0 then
    raise exception 'Informe ao menos uma movimentação.' using errcode = 'P0001';
  end if;
  for m in select * from jsonb_array_elements(p_movements) loop
    insert into public.stock_movements (
      lot_id, product_id, type, quantity, reason,
      sale_id, dispensation_id, nfe_import_id, inventory_count_id, transfer_group, reverses_movement_id, loss_reason_code
    ) values (
      (m ->> 'lot_id')::uuid, (m ->> 'product_id')::uuid, (m ->> 'type')::public.movement_type,
      (m ->> 'quantity')::integer, m ->> 'reason',
      (m ->> 'sale_id')::uuid, (m ->> 'dispensation_id')::uuid, (m ->> 'nfe_import_id')::uuid,
      (m ->> 'inventory_count_id')::uuid, (m ->> 'transfer_group')::uuid, (m ->> 'reverses_movement_id')::bigint,
      (m ->> 'loss_reason_code')::smallint
    ) returning * into r;
    return next r;
  end loop;
end $$;

-- ---------- tipos de receita: C2 (retinoides) usa Notificação de Receita Especial ----------
create or replace function public.required_prescription_kinds(p_class public.product_class, p_list public.controlled_list)
returns public.prescription_kind[]
language sql immutable set search_path = public as $$
  select case
    when p_class = 'controlled' and p_list in ('A1', 'A2', 'A3') then array['notification_a']::public.prescription_kind[]
    when p_class = 'controlled' and p_list in ('B1', 'B2') then array['notification_b']::public.prescription_kind[]
    when p_class = 'controlled' and p_list = 'C2' then array['notification_special']::public.prescription_kind[]
    when p_class = 'controlled' then array['special_control']::public.prescription_kind[]
    when p_class = 'antimicrobial' then array['antimicrobial', 'special_control']::public.prescription_kind[]
    when p_class = 'glp1' then array['special_control', 'common']::public.prescription_kind[]
    else null
  end
$$;

-- ---------- create_dispensation: campos novos + exigências do SNGPC ----------
-- Controlado → comprador obrigatório (nome, tipo/número/órgão/UF do documento).
-- Antimicrobiano → paciente obrigatório (nome, idade + unidade, sexo); prolonged_use por item.
-- Conselho: controlado humano aceita CRO/CRF/CRM/RMS; uso veterinário só CRMV; antimicrobiano todos.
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
  v_has_ctrl boolean := false;
  v_has_amb  boolean := false;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'A dispensação precisa de ao menos um item.' using errcode = 'P0001';
  end if;

  insert into public.prescriptions (kind, prescriber_name, prescriber_council, prescriber_number, prescriber_uf,
                                    patient_name, patient_document, patient_birth_date, patient_sex,
                                    patient_age, patient_age_unit, usage,
                                    buyer_name, buyer_document, buyer_document_type, buyer_document_issuer, buyer_document_uf,
                                    prescribed_on, notification_number, is_electronic, sncr_reference)
  values ((p_prescription ->> 'kind')::public.prescription_kind, p_prescription ->> 'prescriber_name',
          (p_prescription ->> 'prescriber_council')::public.prescriber_council, p_prescription ->> 'prescriber_number',
          upper(p_prescription ->> 'prescriber_uf'), p_prescription ->> 'patient_name',
          nullif(p_prescription ->> 'patient_document', ''), (p_prescription ->> 'patient_birth_date')::date,
          nullif(p_prescription ->> 'patient_sex', ''),
          (p_prescription ->> 'patient_age')::integer, nullif(p_prescription ->> 'patient_age_unit', ''),
          coalesce((p_prescription ->> 'usage')::public.medication_usage, 'human'),
          nullif(p_prescription ->> 'buyer_name', ''), nullif(p_prescription ->> 'buyer_document', ''),
          nullif(p_prescription ->> 'buyer_document_type', ''), nullif(upper(p_prescription ->> 'buyer_document_issuer'), ''),
          nullif(upper(p_prescription ->> 'buyer_document_uf'), ''),
          (p_prescription ->> 'prescribed_on')::date, nullif(p_prescription ->> 'notification_number', ''),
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
    if v_product.classification = 'controlled' then v_has_ctrl := true; end if;
    if v_product.classification = 'antimicrobial' then v_has_amb := true; end if;
    if v_product.classification = 'controlled' and v_product.controlled_list in ('A1','A2','A3','B1','B2')
       and (v_presc.patient_document is null or v_presc.notification_number is null) then
      raise exception 'Listas A e B exigem documento do paciente e número da notificação.' using errcode = 'P0001';
    end if;
    if v_product.classification = 'antimicrobial' and (v_line ->> 'prolonged_use') is null then
      raise exception 'Informe se o uso de % é prolongado (SNGPC).', v_product.name using errcode = 'P0001';
    end if;

    v_qty := (v_line ->> 'quantity')::integer;
    if v_qty is null or v_qty <= 0 or v_qty > 999 then
      raise exception 'Quantidade inválida para % (1 a 999).', v_product.name using errcode = 'P0001';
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
      insert into public.dispensation_items (dispensation_id, product_id, lot_id, quantity, prolonged_use)
      values (v_disp.id, v_product.id, v_lot.id, (v_alloc ->> 'quantity')::integer,
              case when v_product.classification = 'antimicrobial' then (v_line ->> 'prolonged_use')::boolean end)
      returning * into v_item;
      v_items := v_items || to_jsonb(v_item);
    end loop;
  end loop;

  -- Exigências por classe (SNGPC)
  if v_has_ctrl and (v_presc.buyer_name is null or v_presc.buyer_document is null or v_presc.buyer_document_type is null
                     or v_presc.buyer_document_issuer is null or v_presc.buyer_document_uf is null) then
    raise exception 'Controlado exige os dados do comprador: nome, tipo, número, órgão expedidor e UF do documento.' using errcode = 'P0001';
  end if;
  if v_has_amb and (v_presc.patient_age is null or v_presc.patient_sex is null) then
    raise exception 'Antimicrobiano exige idade e sexo do paciente.' using errcode = 'P0001';
  end if;
  if v_has_ctrl and v_presc.usage = 'human' and v_presc.prescriber_council not in ('CRO', 'CRF', 'CRM', 'RMS') then
    raise exception 'Para controlado de uso humano, o conselho do prescritor deve ser CRM, CRO, CRF ou RMS.' using errcode = 'P0001';
  end if;
  if v_presc.usage = 'veterinary' and v_presc.prescriber_council <> 'CRMV' then
    raise exception 'Uso veterinário exige prescritor com CRMV.' using errcode = 'P0001';
  end if;

  return jsonb_build_object('prescription', to_jsonb(v_presc), 'dispensation', to_jsonb(v_disp), 'items', v_items);
end $$;


-- ---------- sngpc_unit: padrão "caixa" para controlado/antimicrobiano (a UI pode escolher frasco) ----------
create or replace function public.products_sngpc_unit_default() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.classification in ('controlled', 'antimicrobial') and new.sngpc_unit is null then
    new.sngpc_unit := 'box';
  end if;
  return new;
end $$;
create trigger products_sngpc_unit_default before insert or update of classification, sngpc_unit on public.products
  for each row execute function public.products_sngpc_unit_default();

-- ---------- NF-e: controlado/antimicrobiano entra na EMBALAGEM (fator forçado a 1) ----------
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
  v_class     public.product_class;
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
                                   manufacturer_id, min_stock, sngpc_unit)
      values (v_np ->> 'name', nullif(v_np ->> 'ean', ''), v_np ->> 'active_ingredient', v_np ->> 'presentation',
              nullif(v_np ->> 'ncm', ''), nullif(v_np ->> 'anvisa_registry', ''),
              coalesce((v_np ->> 'classification')::public.product_class, 'free'),
              (v_np ->> 'controlled_list')::public.controlled_list,
              round(v_item.unit_cost / v_factor, 4), coalesce((v_np ->> 'sale_price')::numeric, 0), (v_np ->> 'pmc')::numeric,
              (v_np ->> 'manufacturer_id')::uuid, coalesce((v_np ->> 'min_stock')::integer, 0),
              (v_np ->> 'sngpc_unit')::public.sngpc_unit)
      returning id into v_product;
      v_created := v_created || to_jsonb(v_product);
    end if;

    -- ADR-020: controlado/antimicrobiano é escriturado na embalagem → fator 1
    select classification into v_class from public.products where id = v_product;
    if v_class in ('controlled', 'antimicrobial') then
      v_factor := 1;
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

grant execute on function public.register_movements(jsonb) to authenticated;
