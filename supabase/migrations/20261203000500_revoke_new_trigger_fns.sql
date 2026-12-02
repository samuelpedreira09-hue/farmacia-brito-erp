-- Funções de trigger novas (ADR-020) não devem ser executáveis via RPC (advisors 02/12/2026). Ver ADR-012.
revoke all on function public.stock_movements_loss_reason_guard() from public, anon, authenticated;
revoke all on function public.products_sngpc_unit_default() from public, anon, authenticated;
