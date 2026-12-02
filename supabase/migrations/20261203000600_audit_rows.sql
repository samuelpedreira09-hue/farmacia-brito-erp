-- =====================================================================
-- F3 — Auditoria legível (ADR-022). security_invoker: só admin lê audit_log (RLS da 0200). Dono: Maestro.
-- changed_fields: chaves cujo valor mudou entre old_data e new_data (UPDATE); em INSERT/DELETE, vazio.
-- =====================================================================
create view public.v_audit_rows with (security_invoker = true) as
  select a.id,
         a.table_name,
         a.record_id,
         a.action,
         a.changed_at,
         a.changed_by,
         coalesce(p.full_name, case when a.changed_by is null then 'Sistema' else '' end) as changed_by_name,
         coalesce((
           select array_agg(k order by k)
           from jsonb_object_keys(coalesce(a.new_data, '{}'::jsonb)) k
           where a.action = 'UPDATE'
             and k not in ('updated_at', 'search_name', 'search_ingredient')
             and (a.old_data -> k) is distinct from (a.new_data -> k)
         ), '{}'::text[]) as changed_fields,
         a.old_data,
         a.new_data,
         public.search_normalize(concat_ws(' ', a.table_name, a.record_id, p.full_name,
           a.new_data ->> 'name', a.new_data ->> 'lot_number', a.old_data ->> 'name')) as search_text
  from public.audit_log a
  left join public.profiles p on p.id = a.changed_by;

grant select on public.v_audit_rows to authenticated;
