-- ZS Tech portal - direct messages between the admin and the leads caller
--
-- Each caller has one conversation with the admin. Callers can send as
-- themselves and flag admin messages as read; everything else stays admin-only.

create table if not exists public.team_messages (
  id uuid primary key default gen_random_uuid(),
  caller_id uuid not null references public.profiles(id) on delete cascade,
  sender_role text not null check (sender_role in ('admin', 'caller')),
  body text not null check (char_length(body) between 1 and 4000),
  read_by_admin boolean not null default false,
  read_by_caller boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists team_messages_caller_idx on public.team_messages (caller_id, created_at);

alter table public.team_messages enable row level security;

drop policy if exists "team_messages_admin_all" on public.team_messages;
create policy "team_messages_admin_all" on public.team_messages
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "team_messages_caller_read" on public.team_messages;
create policy "team_messages_caller_read" on public.team_messages
  for select to authenticated
  using (public.is_caller() and caller_id = auth.uid());

drop policy if exists "team_messages_caller_insert" on public.team_messages;
create policy "team_messages_caller_insert" on public.team_messages
  for insert to authenticated
  with check (public.is_caller() and caller_id = auth.uid() and sender_role = 'caller');

drop policy if exists "team_messages_caller_update" on public.team_messages;
create policy "team_messages_caller_update" on public.team_messages
  for update to authenticated
  using (public.is_caller() and caller_id = auth.uid())
  with check (public.is_caller() and caller_id = auth.uid());

-- Callers may only mark admin messages as read.
create or replace function public.guard_caller_team_message_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.is_caller() then
    new.id := old.id;
    new.caller_id := old.caller_id;
    new.sender_role := old.sender_role;
    new.body := old.body;
    new.read_by_admin := old.read_by_admin;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists team_messages_guard_caller on public.team_messages;
create trigger team_messages_guard_caller
  before update on public.team_messages
  for each row execute function public.guard_caller_team_message_update();

do $$
begin
  alter publication supabase_realtime add table public.team_messages;
exception
  when duplicate_object then null;
end $$;
