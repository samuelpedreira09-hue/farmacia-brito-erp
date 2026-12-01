-- Usuários de desenvolvimento (somente ambiente local/teste). Dono: Maestro.
-- IDs fixos para os seeds referenciarem em created_by / user_id.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'gerente@farmaciabrito.dev'),
  ('00000000-0000-4000-8000-000000000002', 'rt@farmaciabrito.dev'),
  ('00000000-0000-4000-8000-000000000003', 'balcao@farmaciabrito.dev'),
  ('00000000-0000-4000-8000-000000000004', 'estoque@farmaciabrito.dev')
on conflict (id) do nothing;

insert into public.profiles (id, full_name, role, crf_number, crf_uf) values
  ('00000000-0000-4000-8000-000000000001', 'Gerente Brito', 'admin', null, null),
  ('00000000-0000-4000-8000-000000000002', 'Farmacêutica RT', 'pharmacist', '12345', 'BA'),
  ('00000000-0000-4000-8000-000000000003', 'Balconista Brito', 'clerk', null, null),
  ('00000000-0000-4000-8000-000000000004', 'Estoquista Brito', 'stock_keeper', null, null)
on conflict (id) do nothing;
