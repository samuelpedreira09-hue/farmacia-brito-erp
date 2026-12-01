-- =====================================================================
-- Busca de produtos no banco (Ctrl+K / products.search), insensível a acento e caixa.
-- search_normalize() é IMMUTABLE (lower + translate) para poder ser usada em coluna gerada e índice.
-- Dono: Maestro. Ver ADR-011.
-- =====================================================================

create or replace function public.search_normalize(p text) returns text
language sql immutable parallel safe as $$
  select lower(translate(coalesce(p, ''),
    'ÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
    'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'))
$$;

alter table public.products
  add column search_name text generated always as (public.search_normalize(name)) stored,
  add column search_ingredient text generated always as (public.search_normalize(active_ingredient)) stored;

-- prefixo (rank 1) usa text_pattern_ops; "contém" (rank 2) faz scan limitado — ok para o porte de uma farmácia
create index products_search_name_idx on public.products (search_name text_pattern_ops) where active;
create index products_search_ingredient_idx on public.products (search_ingredient text_pattern_ops) where active;

grant execute on function public.search_normalize(text) to authenticated;
