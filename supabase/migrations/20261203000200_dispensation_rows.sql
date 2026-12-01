-- =====================================================================
-- Fila/histórico de dispensações (pedido do T2, F3-T2-01). Sem CPF/documentos (LGPD: lista não expõe).
-- security_invoker: RLS de dispensations/prescriptions vale (estoquista não vê). Dono: Maestro.
-- =====================================================================
create view public.v_dispensation_rows with (security_invoker = true) as
  select d.id,
         d.status,
         d.created_at,
         coalesce(cb.full_name, '')                      as created_by_name,
         d.finalized_at,
         fb.full_name                                    as finalized_by_name,
         pr.patient_name,
         pr.prescriber_name || ' — ' || pr.prescriber_council || ' ' || pr.prescriber_number || '/' || pr.prescriber_uf as prescriber,
         pr.kind                                         as prescription_kind,
         coalesce(it.items, '[]'::jsonb)                 as items,
         (d.status = 'pending')                          as pending_first,
         public.search_normalize(concat_ws(' ', pr.patient_name, pr.prescriber_name, pr.prescriber_number, it.names)) as search_text
  from public.dispensations d
  join public.prescriptions pr on pr.id = d.prescription_id
  left join public.profiles cb on cb.id = d.created_by
  left join public.profiles fb on fb.id = d.finalized_by
  left join lateral (
    select jsonb_agg(jsonb_build_object('product_name', p.name, 'lot_number', l.lot_number, 'quantity', di.quantity)
                     order by p.name, l.lot_number) as items,
           string_agg(p.name, ' ') as names
    from public.dispensation_items di
    join public.products p on p.id = di.product_id
    join public.lots l on l.id = di.lot_id
    where di.dispensation_id = d.id
  ) it on true;

grant select on public.v_dispensation_rows to authenticated;
