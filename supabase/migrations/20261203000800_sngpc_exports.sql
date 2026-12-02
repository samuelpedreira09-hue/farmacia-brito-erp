-- =====================================================================
-- F3 — Exportação SNGPC (ADR-023). Dono: Maestro.
-- settings: CPF do transmissor (RT) e o mapeamento tipo de documento → código st_TipoDocumento,
-- preenchido pelo gerente a partir do XSD oficial (sngpcSimpleTypes.xsd), que não pôde ser lido automaticamente.
-- sngpc_exports: histórico dos arquivos gerados (o XML fica guardado para reenvio/auditoria).
-- =====================================================================
alter table public.settings
  add column sngpc_transmitter_cpf char(11) check (sngpc_transmitter_cpf ~ '^[0-9]{11}$'),
  add column sngpc_document_codes jsonb not null default '{}'::jsonb;  -- ex.: {"rg":"2","cpf":"…"}

create type public.sngpc_export_kind as enum ('movement', 'inventory');
create type public.sngpc_export_status as enum ('generated', 'sent', 'accepted', 'rejected');

create table public.sngpc_exports (
  id           uuid primary key default gen_random_uuid(),
  kind         public.sngpc_export_kind not null,
  period_from  date not null,
  period_to    date not null,
  status       public.sngpc_export_status not null default 'generated',
  filename     text not null,
  xml          text not null,
  movements    integer not null default 0,
  notes        text,
  created_by   uuid not null default auth.uid() references public.profiles (id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint period_order check (period_from <= period_to)
);
create index sngpc_exports_period_idx on public.sngpc_exports (kind, period_from desc);
create trigger sngpc_exports_updated_at before update on public.sngpc_exports
  for each row execute function public.set_updated_at();
create trigger sngpc_exports_audit after insert or update or delete on public.sngpc_exports
  for each row execute function public.audit_trigger();

alter table public.sngpc_exports enable row level security;
create policy sngpc_exports_select on public.sngpc_exports for select to authenticated
  using (public.has_role('admin', 'pharmacist'));
create policy sngpc_exports_insert on public.sngpc_exports for insert to authenticated
  with check (public.has_role('admin', 'pharmacist') and created_by = (select auth.uid()));
create policy sngpc_exports_update on public.sngpc_exports for update to authenticated
  using (public.has_role('admin', 'pharmacist')) with check (public.has_role('admin', 'pharmacist'));
grant select, insert, update on public.sngpc_exports to authenticated;

-- Escrituração completa para o XML de movimentação: entradas (NF + fornecedor), vendas com receita,
-- perdas/vencimentos e transferências de controlados e antimicrobianos, com unidade SNGPC.
create view public.v_sngpc_movements with (security_invoker = true) as
  select m.id as movement_id, m.occurred_at, (m.occurred_at at time zone 'America/Bahia')::date as occurred_on,
         m.type, abs(m.quantity) as quantity, m.reverses_movement_id, m.loss_reason_code,
         p.id as product_id, p.name as product_name, p.anvisa_registry, p.classification, p.controlled_list, p.sngpc_unit,
         l.lot_number,
         coalesce(n.number, l.invoice_number) as invoice_number, n.issued_at as invoice_issued_at,
         coalesce(s.cnpj, n.supplier_cnpj) as supplier_cnpj,
         d.id as dispensation_id, di.prolonged_use,
         pr.kind as prescription_kind, pr.notification_number, pr.prescribed_on, pr.usage,
         pr.prescriber_name, pr.prescriber_council, pr.prescriber_number, pr.prescriber_uf,
         pr.patient_name, pr.patient_age, pr.patient_age_unit, pr.patient_sex,
         pr.buyer_name, pr.buyer_document, pr.buyer_document_type, pr.buyer_document_issuer, pr.buyer_document_uf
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

grant select on public.v_sngpc_movements to authenticated;
