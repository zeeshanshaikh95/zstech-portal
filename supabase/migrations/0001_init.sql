-- ZS Tech Client Portal — V1 schema
-- Run in the Supabase SQL editor or with `supabase db push`.

create extension if not exists pgcrypto;

-- ---------- tables ----------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'client' check (role in ('client', 'admin')),
  full_name text not null default '',
  business_name text not null default '',
  email text not null default '',
  phone text,
  language text not null default 'en' check (language in ('en', 'hi')),
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  must_change_password boolean not null default true,
  referral_code text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.public_settings (
  id int primary key default 1 check (id = 1),
  whatsapp_number text not null default '',
  manager_display text not null default 'Manager',
  cloudinary_cloud_name text not null default '',
  cloudinary_upload_preset text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.private_settings (
  id int primary key default 1 check (id = 1),
  upi_qr_url text,
  upi_id text,
  updated_at timestamptz not null default now()
);

insert into public.public_settings (id) values (1) on conflict (id) do nothing;
insert into public.private_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  service_type text not null check (service_type in ('website', 'mobile_app', 'social_media', 'ai_automation', 'ecommerce', 'brand_design')),
  name text not null,
  stage_index int not null default 0,
  progress int not null default 0 check (progress between 0 and 100),
  status text not null default 'active' check (status in ('active', 'completed', 'stopped')),
  started_at date,
  completed_at date,
  expires_at date,
  renewal_type text not null default 'none' check (renewal_type in ('monthly', 'yearly', 'none')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  service_id uuid references public.services(id) on delete set null,
  invoice_number text not null,
  invoice_date date not null default current_date,
  due_date date,
  amount numeric(12,2) not null check (amount >= 0),
  currency text not null default 'INR',
  status text not null default 'due' check (status in ('due', 'paid')),
  cloudinary_url text,
  file_type text not null default 'image' check (file_type in ('image', 'pdf')),
  notes text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, invoice_number)
);

create table if not exists public.calendar_months (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  month int not null check (month between 1 and 12),
  year int not null check (year between 2020 and 2100),
  status text not null default 'draft' check (status in ('draft', 'shared', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, month, year)
);

create table if not exists public.calendar_posts (
  id uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references public.calendar_months(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  day int not null check (day between 1 and 31),
  title text not null default '',
  caption text default '',
  image_url text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'change_requested')),
  client_comment text,
  admin_note text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (calendar_id, day)
);

create table if not exists public.calendar_reports (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  month int not null check (month between 1 and 12),
  year int not null check (year between 2020 and 2100),
  posts_count int not null default 0,
  likes int not null default 0,
  views int not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  unique (client_id, month, year)
);

create table if not exists public.chat_threads (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null unique references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.chat_threads(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  sender_role text not null check (sender_role in ('client', 'admin')),
  body text not null check (char_length(body) between 1 and 4000),
  read_by_admin boolean not null default false,
  read_by_client boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.queries (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  service_id uuid references public.services(id) on delete set null,
  subject text not null,
  body text not null,
  status text not null default 'open' check (status in ('open', 'replied', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  liked text,
  improve text,
  created_at timestamptz not null default now(),
  unique (client_id, service_id)
);

create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  created_at timestamptz not null default now()
);

create table if not exists public.referral_events (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  business_name text not null,
  contact_name text,
  deal_value numeric(12,2) not null default 0,
  status text not null default 'joined' check (status in ('joined', 'closed', 'paid')),
  commission numeric(12,2) not null default 0,
  notes text,
  joined_at timestamptz not null default now(),
  closed_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- helpers ----------

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.is_ready_client()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role = 'client'
      and must_change_password = false
  );
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    if new.role is distinct from old.role then
      raise exception 'You cannot change this field';
    end if;
    if new.referral_code is distinct from old.referral_code then
      raise exception 'You cannot change this field';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.set_referral_commission()
returns trigger
language plpgsql
as $$
begin
  if new.status in ('closed', 'paid') then
    new.commission = round(coalesce(new.deal_value, 0) * 0.10, 2);
    if new.closed_at is null then new.closed_at = now(); end if;
    if new.status = 'paid' and new.paid_at is null then new.paid_at = now(); end if;
  else
    new.commission = 0;
    new.closed_at = null;
    new.paid_at = null;
  end if;
  return new;
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text;
  v_name text;
  v_business text;
  v_phone text;
  v_force boolean;
  v_code text;
begin
  v_role := coalesce(new.raw_user_meta_data->>'role', 'client');
  if v_role not in ('client', 'admin') then v_role := 'client'; end if;
  v_name := coalesce(new.raw_user_meta_data->>'full_name', '');
  v_business := coalesce(new.raw_user_meta_data->>'business_name', '');
  v_phone := new.raw_user_meta_data->>'phone';
  v_force := coalesce((new.raw_user_meta_data->>'must_change_password')::boolean, true);
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.profiles (id, role, full_name, business_name, email, phone, must_change_password, referral_code)
  values (new.id, v_role, v_name, v_business, new.email, v_phone, v_force, v_code)
  on conflict (id) do nothing;

  if v_role = 'client' then
    insert into public.chat_threads (client_id) values (new.id) on conflict (client_id) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.complete_password_change()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.profiles
  set must_change_password = false
  where id = auth.uid();
end;
$$;

create or replace function public.respond_to_calendar_post(
  p_post_id uuid,
  p_status text,
  p_comment text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_status not in ('approved', 'change_requested') then
    raise exception 'Invalid status';
  end if;
  if not public.is_ready_client() then
    raise exception 'Not allowed';
  end if;

  update public.calendar_posts
  set status = p_status,
      client_comment = case when p_status = 'change_requested' then p_comment else client_comment end,
      approved_at = case when p_status = 'approved' then now() else null end,
      updated_at = now()
  where id = p_post_id and client_id = auth.uid();

  if not found then
    raise exception 'Post not found';
  end if;
end;
$$;

create or replace function public.raise_query(
  p_service_id uuid,
  p_subject text,
  p_body text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_client uuid := auth.uid();
  v_thread uuid;
  v_query uuid;
begin
  if not public.is_ready_client() then
    raise exception 'Not allowed';
  end if;
  if p_service_id is not null and not exists (
    select 1 from public.services where id = p_service_id and client_id = v_client
  ) then
    raise exception 'Service not found';
  end if;

  insert into public.queries (client_id, service_id, subject, body)
  values (v_client, p_service_id, p_subject, p_body)
  returning id into v_query;

  select id into v_thread from public.chat_threads where client_id = v_client;
  if v_thread is null then
    insert into public.chat_threads (client_id) values (v_client) returning id into v_thread;
  end if;

  insert into public.chat_messages (thread_id, client_id, sender_id, sender_role, body)
  values (v_thread, v_client, v_client, 'client', p_subject || E'\n\n' || p_body);

  return v_query;
end;
$$;

create or replace function public.mark_thread_read(p_as text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_as = 'admin' and public.is_admin() then
    update public.chat_messages set read_by_admin = true
    where read_by_admin = false and sender_role = 'client';
  elsif p_as = 'client' and public.is_ready_client() then
    update public.chat_messages set read_by_client = true
    where client_id = auth.uid() and read_by_client = false and sender_role = 'admin';
  else
    raise exception 'Not allowed';
  end if;
end;
$$;

-- ---------- triggers ----------

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();

drop trigger if exists protect_profile_fields on public.profiles;
create trigger protect_profile_fields before update on public.profiles for each row execute function public.protect_profile_fields();

drop trigger if exists services_updated_at on public.services;
create trigger services_updated_at before update on public.services for each row execute function public.set_updated_at();

drop trigger if exists invoices_updated_at on public.invoices;
create trigger invoices_updated_at before update on public.invoices for each row execute function public.set_updated_at();

drop trigger if exists calendar_months_updated_at on public.calendar_months;
create trigger calendar_months_updated_at before update on public.calendar_months for each row execute function public.set_updated_at();

drop trigger if exists calendar_posts_updated_at on public.calendar_posts;
create trigger calendar_posts_updated_at before update on public.calendar_posts for each row execute function public.set_updated_at();

drop trigger if exists queries_updated_at on public.queries;
create trigger queries_updated_at before update on public.queries for each row execute function public.set_updated_at();

drop trigger if exists referral_events_updated_at on public.referral_events;
create trigger referral_events_updated_at before update on public.referral_events for each row execute function public.set_updated_at();

drop trigger if exists referral_events_commission on public.referral_events;
create trigger referral_events_commission before insert or update on public.referral_events for each row execute function public.set_referral_commission();

-- ---------- row level security ----------

alter table public.profiles enable row level security;
alter table public.public_settings enable row level security;
alter table public.private_settings enable row level security;
alter table public.services enable row level security;
alter table public.invoices enable row level security;
alter table public.calendar_months enable row level security;
alter table public.calendar_posts enable row level security;
alter table public.calendar_reports enable row level security;
alter table public.chat_threads enable row level security;
alter table public.chat_messages enable row level security;
alter table public.queries enable row level security;
alter table public.feedback enable row level security;
alter table public.files enable row level security;
alter table public.referral_events enable row level security;

-- profiles

drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles_insert_admin" on public.profiles;
create policy "profiles_insert_admin" on public.profiles
  for insert with check (public.is_admin());

drop policy if exists "profiles_update_own_or_admin" on public.profiles;
create policy "profiles_update_own_or_admin" on public.profiles
  for update using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- public settings

drop policy if exists "public_settings_read_all" on public.public_settings;
create policy "public_settings_read_all" on public.public_settings
  for select using (true);

drop policy if exists "public_settings_admin_write" on public.public_settings;
create policy "public_settings_admin_write" on public.public_settings
  for all using (public.is_admin()) with check (public.is_admin());

-- private settings

drop policy if exists "private_settings_read_auth" on public.private_settings;
create policy "private_settings_read_auth" on public.private_settings
  for select using (auth.uid() is not null);

drop policy if exists "private_settings_admin_write" on public.private_settings;
create policy "private_settings_admin_write" on public.private_settings
  for all using (public.is_admin()) with check (public.is_admin());

-- services

drop policy if exists "services_read_own_or_admin" on public.services;
create policy "services_read_own_or_admin" on public.services
  for select using (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "services_admin_write" on public.services;
create policy "services_admin_write" on public.services
  for all using (public.is_admin()) with check (public.is_admin());

-- invoices

drop policy if exists "invoices_read_own_or_admin" on public.invoices;
create policy "invoices_read_own_or_admin" on public.invoices
  for select using (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "invoices_admin_write" on public.invoices;
create policy "invoices_admin_write" on public.invoices
  for all using (public.is_admin()) with check (public.is_admin());

-- calendar months

drop policy if exists "calendar_months_read_own_or_admin" on public.calendar_months;
create policy "calendar_months_read_own_or_admin" on public.calendar_months
  for select using (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "calendar_months_admin_write" on public.calendar_months;
create policy "calendar_months_admin_write" on public.calendar_months
  for all using (public.is_admin()) with check (public.is_admin());

-- calendar posts

drop policy if exists "calendar_posts_read_own_or_admin" on public.calendar_posts;
create policy "calendar_posts_read_own_or_admin" on public.calendar_posts
  for select using (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "calendar_posts_admin_write" on public.calendar_posts;
create policy "calendar_posts_admin_write" on public.calendar_posts
  for all using (public.is_admin()) with check (public.is_admin());

-- calendar reports

drop policy if exists "calendar_reports_read_own_or_admin" on public.calendar_reports;
create policy "calendar_reports_read_own_or_admin" on public.calendar_reports
  for select using (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "calendar_reports_admin_write" on public.calendar_reports;
create policy "calendar_reports_admin_write" on public.calendar_reports
  for all using (public.is_admin()) with check (public.is_admin());

-- chat threads

drop policy if exists "chat_threads_read_own_or_admin" on public.chat_threads;
create policy "chat_threads_read_own_or_admin" on public.chat_threads
  for select using (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "chat_threads_admin_write" on public.chat_threads;
create policy "chat_threads_admin_write" on public.chat_threads
  for all using (public.is_admin()) with check (public.is_admin());

-- chat messages

drop policy if exists "chat_messages_read_own_or_admin" on public.chat_messages;
create policy "chat_messages_read_own_or_admin" on public.chat_messages
  for select using (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "chat_messages_insert_own_or_admin" on public.chat_messages;
create policy "chat_messages_insert_own_or_admin" on public.chat_messages
  for insert with check (
    public.is_admin()
    or (
      public.is_ready_client()
      and client_id = auth.uid()
      and sender_id = auth.uid()
      and sender_role = 'client'
    )
  );

drop policy if exists "chat_messages_admin_update" on public.chat_messages;
create policy "chat_messages_admin_update" on public.chat_messages
  for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "chat_messages_admin_delete" on public.chat_messages;
create policy "chat_messages_admin_delete" on public.chat_messages
  for delete using (public.is_admin());

-- queries

drop policy if exists "queries_read_own_or_admin" on public.queries;
create policy "queries_read_own_or_admin" on public.queries
  for select using (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "queries_insert_own_or_admin" on public.queries;
create policy "queries_insert_own_or_admin" on public.queries
  for insert with check (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "queries_admin_update" on public.queries;
create policy "queries_admin_update" on public.queries
  for update using (public.is_admin()) with check (public.is_admin());

-- feedback

drop policy if exists "feedback_read_own_or_admin" on public.feedback;
create policy "feedback_read_own_or_admin" on public.feedback
  for select using (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "feedback_insert_own_or_admin" on public.feedback;
create policy "feedback_insert_own_or_admin" on public.feedback
  for insert with check (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "feedback_admin_write" on public.feedback;
create policy "feedback_admin_write" on public.feedback
  for update using (public.is_admin()) with check (public.is_admin());

-- files

drop policy if exists "files_read_own_or_admin" on public.files;
create policy "files_read_own_or_admin" on public.files
  for select using (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "files_admin_write" on public.files;
create policy "files_admin_write" on public.files
  for all using (public.is_admin()) with check (public.is_admin());

-- referral events

drop policy if exists "referral_events_read_own_or_admin" on public.referral_events;
create policy "referral_events_read_own_or_admin" on public.referral_events
  for select using (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "referral_events_admin_write" on public.referral_events;
create policy "referral_events_admin_write" on public.referral_events
  for all using (public.is_admin()) with check (public.is_admin());

-- ---------- storage ----------

insert into storage.buckets (id, name, public)
values ('client-files', 'client-files', false)
on conflict (id) do nothing;

drop policy if exists "client_files_admin_all" on storage.objects;
create policy "client_files_admin_all" on storage.objects
  for all using (bucket_id = 'client-files' and public.is_admin())
  with check (bucket_id = 'client-files' and public.is_admin());

drop policy if exists "client_files_read_own" on storage.objects;
create policy "client_files_read_own" on storage.objects
  for select using (
    bucket_id = 'client-files'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_ready_client()
  );

-- ---------- realtime ----------

alter publication supabase_realtime add table public.chat_messages;
alter publication supabase_realtime add table public.services;
alter publication supabase_realtime add table public.invoices;
alter publication supabase_realtime add table public.calendar_posts;

-- ---------- grants ----------

grant usage on schema public to anon, authenticated;
grant select on public.public_settings to anon, authenticated;
grant execute on function public.complete_password_change() to authenticated;
grant execute on function public.respond_to_calendar_post(uuid, text, text) to authenticated;
grant execute on function public.raise_query(uuid, text, text) to authenticated;
grant execute on function public.mark_thread_read(text) to authenticated;
