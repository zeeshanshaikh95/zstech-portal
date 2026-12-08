-- ZS Tech portal - cold-caller role: leads-only access
--
-- A caller signs in to the same admin app but only sees the leads workspace.
-- They may read every lead and update only status, follow-up date and notes;
-- creating, deleting and changing any other column stays admin-only.

-- ---------- profiles ----------

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('client', 'admin', 'caller'));

create or replace function public.is_caller()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'caller'
  );
$$;

grant execute on function public.is_caller() to authenticated;

-- ---------- leads ----------

drop policy if exists "leads_caller_read" on public.leads;
create policy "leads_caller_read" on public.leads
  for select to authenticated
  using (public.is_caller());

drop policy if exists "leads_caller_update" on public.leads;
create policy "leads_caller_update" on public.leads
  for update to authenticated
  using (public.is_caller())
  with check (public.is_caller());

-- RLS is row-level, so keep the caller from editing anything except the
-- fields the workspace needs. Admin updates are untouched.
create or replace function public.guard_caller_lead_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.is_caller() then
    new.id := old.id;
    new.company := old.company;
    new.contact_name := old.contact_name;
    new.phone := old.phone;
    new.email := old.email;
    new.services := old.services;
    new.source := old.source;
    new.quote_tier := old.quote_tier;
    new.budget := old.budget;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists leads_guard_caller on public.leads;
create trigger leads_guard_caller
  before update on public.leads
  for each row execute function public.guard_caller_lead_update();

-- ---------- login events ----------
-- Let a caller record their own sign-in so the admin still sees it in Security.

drop policy if exists "admin_login_events_caller_insert" on public.admin_login_events;
create policy "admin_login_events_caller_insert" on public.admin_login_events
  for insert to authenticated
  with check (user_id = auth.uid() and public.is_caller());
