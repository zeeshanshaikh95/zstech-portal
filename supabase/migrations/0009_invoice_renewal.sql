-- Prevent a paid invoice from extending the same service more than once.

alter table public.invoices add column if not exists renewal_applied_at timestamptz;
