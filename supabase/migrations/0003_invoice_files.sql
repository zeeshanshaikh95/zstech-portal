-- Invoice uploads + payment stage.
-- New invoice files live in a private Supabase Storage bucket, not Cloudinary.

alter table public.invoices add column if not exists storage_path text;
alter table public.invoices add column if not exists file_name text;
alter table public.invoices add column if not exists payment_stage text not null default 'unpaid';

alter table public.invoices drop constraint if exists invoices_payment_stage_check;
alter table public.invoices add constraint invoices_payment_stage_check
  check (payment_stage in ('unpaid', 'half_advance', 'half_final', 'full'));

update public.invoices set payment_stage = 'full' where status = 'paid' and payment_stage = 'unpaid';

insert into storage.buckets (id, name, public)
values ('invoices', 'invoices', false)
on conflict (id) do nothing;

drop policy if exists "invoice_files_admin_all" on storage.objects;
create policy "invoice_files_admin_all" on storage.objects
  for all using (bucket_id = 'invoices' and public.is_admin())
  with check (bucket_id = 'invoices' and public.is_admin());

drop policy if exists "invoice_files_read_own" on storage.objects;
create policy "invoice_files_read_own" on storage.objects
  for select using (
    bucket_id = 'invoices'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_ready_client()
  );
