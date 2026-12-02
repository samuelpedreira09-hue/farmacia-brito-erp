-- Enums do SNGPC (ADR-020) em migração própria: valor novo de enum não pode ser usado na mesma transação.
alter type public.prescription_kind add value if not exists 'notification_special';
alter type public.prescriber_council rename value 'OTHER' to 'RMS';
