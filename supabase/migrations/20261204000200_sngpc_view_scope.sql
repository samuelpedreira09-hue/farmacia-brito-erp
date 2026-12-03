-- =====================================================================
-- F4 — Escopo da escrituração SNGPC (achado não bloqueante F4-T2-01; ADR-026). Dono: Maestro.
-- v_sngpc_movements expõe receita, paciente e comprador. Só gerente/RT (exportadores) leem.
-- =====================================================================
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
  where p.classification in ('controlled', 'antimicrobial')
    and public.has_role('admin', 'pharmacist');
