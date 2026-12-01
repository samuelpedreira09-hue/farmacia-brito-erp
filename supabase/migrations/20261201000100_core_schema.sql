-- =====================================================================
-- Farmácia Brito ERP — F0 core schema
-- Dono: Maestro (T1). Ninguém mais altera migrações.
-- Regras: estoque por lote; saldo = soma das movimentações (imutáveis);
-- FEFO no servidor; lote vencido bloqueado para venda; auditoria imutável.
-- =====================================================================


-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type public.app_role as enum ('admin', 'pharmacist', 'clerk', 'stock_keeper');
-- admin = ADMIN/GERENTE · pharmacist = FARMACÊUTICO RT · clerk = BALCONISTA · stock_keeper = ESTOQUISTA

create type public.product_class as enum ('free', 'red_label', 'controlled', 'antimicrobial', 'glp1');

-- Listas da Portaria SVS/MS 344/98
create type public.controlled_list as enum (
  'A1', 'A2', 'A3', 'B1', 'B2', 'C1', 'C2', 'C3', 'C4', 'C5', 'D1', 'D2'
);

create type public.movement_type as enum (
  'entry',       -- entrada (NF)
  'sale',        -- venda
  'return',      -- devolução de cliente
  'adjustment',  -- ajuste
  'loss',        -- perda/avaria
  'expiry',      -- baixa por vencimento
  'transfer',    -- transferência (entre locais; par de movimentos com transfer_group)
  'inventory'    -- acerto de inventário
);

create type public.prescriber_council as enum ('CRM', 'CRO', 'CRMV', 'COREN', 'CRF', 'OTHER');

create type public.prescription_kind as enum (
  'notification_a',      -- Notificação de Receita A (amarela)
  'notification_b',      -- Notificação de Receita B/B2 (azul)
  'special_control',     -- Receita de Controle Especial (2 vias) — C1, C5 etc.
  'antimicrobial',       -- Receita de antimicrobiano (RDC 471/2021)
  'common'
);

create type public.dispensation_status as enum ('pending', 'finalized', 'cancelled');
create type public.sale_status as enum ('open', 'completed', 'cancelled');
create type public.nfe_import_status as enum ('draft', 'confirmed', 'cancelled');

-- ---------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------
create or replace function public.app_today() returns date
language sql stable as $$
  select (now() at time zone 'America/Bahia')::date
$$;

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Perfis e configurações
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete restrict,
  full_name   text not null check (length(trim(full_name)) > 0),
  role        public.app_role not null default 'clerk',
  crf_number  text,            -- obrigatório para farmacêutico RT
  crf_uf      char(2),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint pharmacist_has_crf check (role <> 'pharmacist' or (crf_number is not null and crf_uf is not null))
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.current_app_role() returns public.app_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.has_role(variadic roles public.app_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.current_app_role() = any (roles), false)
$$;

-- Singleton de configurações (faixas de validade configuráveis)
create table public.settings (
  id                     boolean primary key default true check (id),
  expiry_critical_days   integer not null default 30 check (expiry_critical_days >= 0),
  expiry_warning_days    integer not null default 90,
  pharmacy_name          text not null default 'Farmácia Brito',
  pharmacy_cnpj          text,
  afe_number             text,   -- Autorização de Funcionamento (SNGPC)
  timezone               text not null default 'America/Bahia',
  updated_at             timestamptz not null default now(),
  constraint warning_after_critical check (expiry_warning_days > expiry_critical_days)
);
insert into public.settings (id) values (true);
create trigger settings_updated_at before update on public.settings
  for each row execute function public.set_updated_at();

-- Faixa de validade: expired (<0) | critical (0..critical) | warning (..warning) | ok (>warning)
create or replace function public.expiry_status(p_expires_on date, p_today date default public.app_today())
returns text language sql stable as $$
  select case
    when p_expires_on - p_today < 0 then 'expired'
    when p_expires_on - p_today <= s.expiry_critical_days then 'critical'
    when p_expires_on - p_today <= s.expiry_warning_days then 'warning'
    else 'ok'
  end
  from public.settings s
$$;

-- ---------------------------------------------------------------------
-- Cadastros
-- ---------------------------------------------------------------------
create table public.manufacturers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  cnpj        char(14) unique check (cnpj ~ '^[0-9]{14}$'),
  created_at  timestamptz not null default now()
);

create table public.suppliers (
  id           uuid primary key default gen_random_uuid(),
  cnpj         char(14) not null unique check (cnpj ~ '^[0-9]{14}$'),
  legal_name   text not null,
  trade_name   text,
  state_registration text,
  phone        text,
  email        text,
  address      jsonb,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger suppliers_updated_at before update on public.suppliers
  for each row execute function public.set_updated_at();

create table public.products (
  id                 uuid primary key default gen_random_uuid(),
  ean                varchar(14) unique check (ean ~ '^[0-9]{8,14}$'),
  name               text not null,
  active_ingredient  text,               -- DCB
  manufacturer_id    uuid references public.manufacturers (id),
  presentation       text,               -- ex.: "500 mg, 20 comprimidos"
  anvisa_registry    varchar(13) check (anvisa_registry ~ '^[0-9]{9,13}$'),
  ncm                char(8) check (ncm ~ '^[0-9]{8}$'),
  classification     public.product_class not null default 'free',
  controlled_list    public.controlled_list,
  cost_price         numeric(12, 4) not null default 0 check (cost_price >= 0),
  sale_price         numeric(12, 2) not null default 0 check (sale_price >= 0),
  pmc                numeric(12, 2) check (pmc >= 0),   -- Preço Máximo ao Consumidor
  min_stock          integer not null default 0 check (min_stock >= 0),
  location_aisle     text,   -- gôndola
  location_shelf     text,   -- prateleira
  active             boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint controlled_needs_list check ((classification = 'controlled') = (controlled_list is not null)),
  constraint sale_price_within_pmc check (pmc is null or sale_price <= pmc)
);
create index products_name_idx on public.products using btree (lower(name));
create index products_active_ingredient_idx on public.products using btree (lower(active_ingredient));
create trigger products_updated_at before update on public.products
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- NF-e de entrada (importação com conferência)
-- ---------------------------------------------------------------------
create table public.nfe_imports (
  id               uuid primary key default gen_random_uuid(),
  access_key       char(44) not null unique check (access_key ~ '^[0-9]{44}$'),
  number           text not null,
  series           text not null,
  issued_at        timestamptz not null,
  supplier_cnpj    char(14) not null check (supplier_cnpj ~ '^[0-9]{14}$'),
  supplier_id      uuid references public.suppliers (id),
  total_amount     numeric(14, 2) not null default 0,
  xml_storage_path text,           -- bucket "nfe-xml"
  parsed           jsonb not null, -- resultado bruto do parser (para a tela de conferência)
  status           public.nfe_import_status not null default 'draft',
  created_by       uuid not null default auth.uid() references public.profiles (id),
  created_at       timestamptz not null default now(),
  confirmed_by     uuid references public.profiles (id),
  confirmed_at     timestamptz,
  constraint confirmed_fields check ((status = 'confirmed') = (confirmed_by is not null and confirmed_at is not null))
);

create table public.nfe_import_items (
  id               uuid primary key default gen_random_uuid(),
  nfe_import_id    uuid not null references public.nfe_imports (id) on delete cascade,
  item_number      integer not null,
  supplier_code    text,
  description      text not null,
  ean              varchar(14),
  ncm              char(8),
  quantity         integer not null check (quantity > 0),
  unit_cost        numeric(12, 4) not null check (unit_cost >= 0),
  lot_number       text,
  manufactured_on  date,
  expires_on       date,
  anvisa_registry  varchar(13),
  pmc              numeric(12, 2),
  matched_product_id uuid references public.products (id),  -- preenchido na conferência
  unique (nfe_import_id, item_number)
);

-- ---------------------------------------------------------------------
-- Lotes e movimentações
-- ---------------------------------------------------------------------
create table public.lots (
  id               uuid primary key default gen_random_uuid(),
  product_id       uuid not null references public.products (id),
  lot_number       text not null check (length(trim(lot_number)) > 0),
  manufactured_on  date,
  expires_on       date not null,
  supplier_id      uuid references public.suppliers (id),
  nfe_import_id    uuid references public.nfe_imports (id),
  invoice_number   text,     -- NF de entrada (quando lançada manualmente)
  unit_cost        numeric(12, 4) check (unit_cost >= 0),
  created_by       uuid not null default auth.uid() references public.profiles (id),
  created_at       timestamptz not null default now(),
  unique (product_id, lot_number),
  constraint manufactured_before_expiry check (manufactured_on is null or manufactured_on <= expires_on)
);
create index lots_product_expiry_idx on public.lots (product_id, expires_on, id);
create index lots_expiry_idx on public.lots (expires_on);

-- Vendas (Balcão)
create table public.sales (
  id           uuid primary key default gen_random_uuid(),
  status       public.sale_status not null default 'open',
  total_amount numeric(14, 2) not null default 0 check (total_amount >= 0),
  sold_by      uuid not null default auth.uid() references public.profiles (id),
  created_at   timestamptz not null default now(),
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text
);

create table public.sale_items (
  id          uuid primary key default gen_random_uuid(),
  sale_id     uuid not null references public.sales (id) on delete cascade,
  product_id  uuid not null references public.products (id),
  quantity    integer not null check (quantity > 0),
  unit_price  numeric(12, 2) not null check (unit_price >= 0),
  created_at  timestamptz not null default now()
);

-- Receitas e dispensação de controlados/antimicrobianos (modelo pronto para SNGPC e SNCR)
create table public.prescriptions (
  id                   uuid primary key default gen_random_uuid(),
  kind                 public.prescription_kind not null,
  prescriber_name      text not null,
  prescriber_council   public.prescriber_council not null,
  prescriber_number    text not null,
  prescriber_uf        char(2) not null,
  patient_name         text not null,
  patient_document     text,           -- CPF/RG (obrigatório para lista A/B no SNGPC)
  patient_birth_date   date,
  patient_sex          char(1) check (patient_sex in ('F', 'M')),
  buyer_name           text,           -- comprador, quando diferente do paciente
  buyer_document       text,
  prescribed_on        date not null,
  notification_number  text,           -- numeração da notificação (A/B)
  is_electronic        boolean not null default false,
  sncr_reference       text,           -- reservado: receita eletrônica / SNCR (não integrar ainda)
  storage_path         text,           -- imagem da receita (bucket "prescriptions")
  created_by           uuid not null default auth.uid() references public.profiles (id),
  created_at           timestamptz not null default now()
);

create table public.dispensations (
  id              uuid primary key default gen_random_uuid(),
  prescription_id uuid not null references public.prescriptions (id),
  sale_id         uuid references public.sales (id),
  status          public.dispensation_status not null default 'pending',
  created_by      uuid not null default auth.uid() references public.profiles (id),
  created_at      timestamptz not null default now(),
  finalized_by    uuid references public.profiles (id),
  finalized_at    timestamptz,
  sngpc_exported_at timestamptz,   -- fase 3
  constraint finalized_fields check ((status = 'finalized') = (finalized_by is not null and finalized_at is not null))
);

create table public.dispensation_items (
  id               uuid primary key default gen_random_uuid(),
  dispensation_id  uuid not null references public.dispensations (id) on delete cascade,
  product_id       uuid not null references public.products (id),
  lot_id           uuid not null references public.lots (id),
  quantity         integer not null check (quantity > 0)
);

-- Movimentações: ÚNICA fonte do saldo. Sinal: + entra, - sai.
create table public.stock_movements (
  id                    bigint generated always as identity primary key,
  lot_id                uuid not null references public.lots (id),
  product_id            uuid not null references public.products (id),
  type                  public.movement_type not null,
  quantity              integer not null check (quantity <> 0),
  reason                text not null check (length(trim(reason)) > 0),
  user_id               uuid not null default auth.uid() references public.profiles (id),
  occurred_at           timestamptz not null default now(),
  sale_id               uuid references public.sales (id),
  dispensation_id       uuid references public.dispensations (id),
  nfe_import_id         uuid references public.nfe_imports (id),
  inventory_count_id    uuid,                 -- F2 (tabela de inventário)
  transfer_group        uuid,                 -- liga os dois lados de uma transferência
  reverses_movement_id  bigint unique references public.stock_movements (id),  -- estorno (1 por movimento)
  constraint sign_by_type check (
    case type
      when 'entry'  then quantity > 0
      when 'return' then quantity > 0
      when 'sale'   then quantity < 0
      when 'loss'   then quantity < 0
      when 'expiry' then quantity < 0
      else true      -- adjustment, transfer, inventory: qualquer sinal
    end
    or reverses_movement_id is not null   -- estorno inverte o sinal do original
  ),
  constraint transfer_has_group check (type <> 'transfer' or transfer_group is not null)
);
create index stock_movements_lot_idx on public.stock_movements (lot_id);
create index stock_movements_product_time_idx on public.stock_movements (product_id, occurred_at desc);
create index stock_movements_sale_idx on public.stock_movements (sale_id) where sale_id is not null;

-- Saldos (sempre derivados)
create view public.lot_balances with (security_invoker = true) as
  select l.id as lot_id,
         l.product_id,
         l.lot_number,
         l.expires_on,
         coalesce(sum(m.quantity), 0)::integer as balance,
         public.expiry_status(l.expires_on) as expiry_status
  from public.lots l
  left join public.stock_movements m on m.lot_id = l.id
  group by l.id;

create view public.product_stock with (security_invoker = true) as
  select p.id as product_id,
         coalesce(sum(lb.balance), 0)::integer as total_balance,
         coalesce(sum(lb.balance) filter (where lb.expiry_status <> 'expired'), 0)::integer as sellable_balance,
         min(lb.expires_on) filter (where lb.balance > 0 and lb.expiry_status <> 'expired') as next_expiry,
         p.min_stock,
         coalesce(sum(lb.balance) filter (where lb.expiry_status <> 'expired'), 0) < p.min_stock as below_min
  from public.products p
  left join public.lot_balances lb on lb.product_id = p.id
  group by p.id;

-- ---------------------------------------------------------------------
-- Regras invioláveis no banco (última linha de defesa; o serviço T2 também valida)
-- ---------------------------------------------------------------------
create or replace function public.stock_movements_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_lot      public.lots%rowtype;
  v_class    public.product_class;
  v_balance  integer;
  v_orig     public.stock_movements%rowtype;
begin
  -- trava a linha do lote: serializa movimentações concorrentes do mesmo lote
  select * into v_lot from public.lots where id = new.lot_id for update;
  if not found then
    raise exception 'Lote não encontrado.' using errcode = 'P0001';
  end if;
  if v_lot.product_id <> new.product_id then
    raise exception 'O lote não pertence ao produto informado.' using errcode = 'P0001';
  end if;

  -- só o próprio usuário autenticado registra movimentos em seu nome
  if auth.uid() is not null and new.user_id <> auth.uid() then
    raise exception 'Movimentação deve ser registrada pelo usuário autenticado.' using errcode = 'P0001';
  end if;

  -- lote vencido: bloqueado para venda (vencendo hoje = 0 dias = crítico, ainda vendável)
  if new.type = 'sale' and new.reverses_movement_id is null and v_lot.expires_on < public.app_today() then
    raise exception 'Lote % vencido em %: bloqueado para venda.', v_lot.lot_number, to_char(v_lot.expires_on, 'DD/MM/YYYY')
      using errcode = 'P0002';
  end if;

  -- ajuste/perda/inventário/vencimento de controlado ou antimicrobiano: só farmacêutico RT
  select classification into v_class from public.products where id = new.product_id;
  if v_class in ('controlled', 'antimicrobial')
     and new.type in ('adjustment', 'loss', 'inventory', 'expiry')
     and auth.uid() is not null
     and not public.has_role('pharmacist') then
    raise exception 'Somente o farmacêutico RT pode ajustar estoque de controlado/antimicrobiano.' using errcode = 'P0003';
  end if;

  -- estorno: mesmo lote, quantidade exatamente oposta
  if new.reverses_movement_id is not null then
    select * into v_orig from public.stock_movements where id = new.reverses_movement_id;
    if v_orig.lot_id <> new.lot_id or v_orig.quantity <> -new.quantity or v_orig.type <> new.type then
      raise exception 'Estorno deve ter mesmo lote, mesmo tipo e quantidade oposta ao original.' using errcode = 'P0001';
    end if;
    if v_orig.reverses_movement_id is not null then
      raise exception 'Não é permitido estornar um estorno.' using errcode = 'P0001';
    end if;
  end if;

  -- saldo nunca negativo
  select coalesce(sum(quantity), 0) into v_balance from public.stock_movements where lot_id = new.lot_id;
  if v_balance + new.quantity < 0 then
    raise exception 'Saldo insuficiente no lote % (saldo %, movimento %).', v_lot.lot_number, v_balance, new.quantity
      using errcode = 'P0004';
  end if;

  return new;
end $$;

create trigger stock_movements_guard before insert on public.stock_movements
  for each row execute function public.stock_movements_guard();

-- Imutabilidade: movimentações e auditoria nunca são alteradas nem apagadas
create or replace function public.forbid_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'Registro imutável (%): use um estorno.', tg_table_name using errcode = 'P0005';
end $$;

create trigger stock_movements_immutable before update or delete on public.stock_movements
  for each row execute function public.forbid_mutation();

-- Dispensação: só farmacêutico RT finaliza; finalizada não volta
create or replace function public.dispensations_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'finalized' and old.status <> 'finalized' then
    if not public.has_role('pharmacist') then
      raise exception 'Somente o farmacêutico RT pode finalizar a dispensação.' using errcode = 'P0003';
    end if;
    new.finalized_by := auth.uid();
    new.finalized_at := now();
  end if;
  if old.status = 'finalized' and new.status <> 'finalized' then
    raise exception 'Dispensação finalizada não pode ser reaberta.' using errcode = 'P0005';
  end if;
  return new;
end $$;

create trigger dispensations_guard before update on public.dispensations
  for each row execute function public.dispensations_guard();

-- Preço: só ADMIN/GERENTE altera custo, venda e PMC
create or replace function public.products_price_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and (new.cost_price, new.sale_price, new.pmc) is distinct from (old.cost_price, old.sale_price, old.pmc)
     and not public.has_role('admin') then
    raise exception 'Somente gerente/administrador altera preços.' using errcode = 'P0003';
  end if;
  return new;
end $$;

create trigger products_price_guard before update on public.products
  for each row execute function public.products_price_guard();

-- Papel: só admin muda papel/ativo (e ninguém se autopromove)
create or replace function public.profiles_role_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and (new.role, new.active) is distinct from (old.role, old.active)
     and not public.has_role('admin') then
    raise exception 'Somente gerente/administrador altera perfis de acesso.' using errcode = 'P0003';
  end if;
  return new;
end $$;

create trigger profiles_role_guard before update on public.profiles
  for each row execute function public.profiles_role_guard();

-- ---------------------------------------------------------------------
-- Auditoria imutável (estoque, preço, permissão, controlados, configurações)
-- ---------------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  table_name  text not null,
  record_id   text not null,
  action      text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_data    jsonb,
  new_data    jsonb,
  changed_by  uuid,
  changed_at  timestamptz not null default now()
);
create index audit_log_record_idx on public.audit_log (table_name, record_id);
create index audit_log_time_idx on public.audit_log (changed_at desc);

create trigger audit_log_immutable before update or delete on public.audit_log
  for each row execute function public.forbid_mutation();

create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  insert into public.audit_log (table_name, record_id, action, old_data, new_data, changed_by)
  values (tg_table_name, coalesce(v_new ->> 'id', v_old ->> 'id'), tg_op, v_old, v_new, auth.uid());
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'settings', 'products', 'lots', 'stock_movements', 'suppliers',
    'nfe_imports', 'sales', 'prescriptions', 'dispensations', 'dispensation_items'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_trigger()',
      t || '_audit', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Registro atômico de movimentações (usado pelo serviço T2 após o plano FEFO)
-- p_movements: [{lot_id, product_id, type, quantity, reason, sale_id?, dispensation_id?,
--                nfe_import_id?, transfer_group?, reverses_movement_id?}]
-- Tudo ou nada; o trigger valida cada linha.
-- ---------------------------------------------------------------------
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
      sale_id, dispensation_id, nfe_import_id, inventory_count_id, transfer_group, reverses_movement_id
    ) values (
      (m ->> 'lot_id')::uuid, (m ->> 'product_id')::uuid, (m ->> 'type')::public.movement_type,
      (m ->> 'quantity')::integer, m ->> 'reason',
      (m ->> 'sale_id')::uuid, (m ->> 'dispensation_id')::uuid, (m ->> 'nfe_import_id')::uuid,
      (m ->> 'inventory_count_id')::uuid, (m ->> 'transfer_group')::uuid, (m ->> 'reverses_movement_id')::bigint
    ) returning * into r;
    return next r;
  end loop;
end $$;
