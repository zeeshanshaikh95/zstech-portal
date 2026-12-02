-- ZS Tech Client Portal â€” admin tools (leads, projects, invoices, content, social, security)
-- Adds the old demo admin's agency features on top of the Supabase portal.

-- ---------- client CRM fields ----------

alter table public.profiles add column if not exists address text;
alter table public.profiles add column if not exists city text;
alter table public.profiles add column if not exists state text;
alter table public.profiles add column if not exists gstin text;
alter table public.profiles add column if not exists notes text;
alter table public.profiles add column if not exists services text[] not null default '{}';

-- ---------- invoices: generator + statuses ----------

alter table public.invoices add column if not exists items jsonb not null default '[]'::jsonb;
alter table public.invoices add column if not exists discount numeric(6,2) not null default 0;
alter table public.invoices add column if not exists tax_rate numeric(6,2) not null default 18;

alter table public.invoices drop constraint if exists invoices_status_check;
update public.invoices set status = 'sent' where status = 'due';
alter table public.invoices add constraint invoices_status_check check (status in ('draft', 'sent', 'paid', 'overdue'));

-- Clients never see draft invoices.
drop policy if exists "invoices_read_own_or_admin" on public.invoices;
create policy "invoices_read_own_or_admin" on public.invoices
  for select using (
    public.is_admin()
    or (client_id = auth.uid() and public.is_ready_client() and status <> 'draft')
  );

-- ---------- leads ----------

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  company text not null,
  contact_name text,
  phone text,
  email text,
  services text[] not null default '{}',
  source text not null default 'Website',
  status text not null default 'new' check (status in ('new', 'contacted', 'qualified', 'proposal', 'won', 'lost')),
  follow_up date,
  notes text,
  quote_tier text not null default 'standard' check (quote_tier in ('standard', 'minimum')),
  budget numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- projects ----------

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  services text[] not null default '{}',
  budget numeric(12,2) not null default 0,
  quote_tier text not null default 'standard' check (quote_tier in ('standard', 'minimum')),
  start_date date,
  due_date date,
  description text,
  status text not null default 'planning' check (status in ('planning', 'in-progress', 'review', 'live', 'paused')),
  progress int not null default 0 check (progress between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- social scheduling ----------

create table if not exists public.social_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  platform text not null default 'Instagram' check (platform in ('Instagram', 'LinkedIn', 'YouTube', 'Facebook', 'X')),
  post_date date not null default current_date,
  status text not null default 'idea' check (status in ('idea', 'draft', 'scheduled', 'published')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- website content editor ----------

create table if not exists public.site_content (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('services', 'testimonials', 'faqs')),
  title text not null,
  subtitle text,
  body text,
  sort_order int not null default 0,
  visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- admin-only business settings ----------

create table if not exists public.admin_settings (
  id int primary key default 1 check (id = 1),
  business_name text not null default 'ZS Tech',
  gstin text not null default '',
  invoice_prefix text not null default 'ZS/2026-27/',
  next_invoice_number int not null default 1,
  default_tax_rate numeric(6,2) not null default 18,
  bank_name text not null default '',
  account_name text not null default '',
  account_number text not null default '',
  ifsc text not null default '',
  terms text not null default 'Payment due within 14 days. Please include the invoice number with your transfer.',
  postiz_url text not null default 'https://app.postiz.com',
  quote_pricing jsonb not null default '{
    "Custom Websites": {"standard": 20000, "minimum": 15000},
    "Social Media": {"standard": 8000, "minimum": 6000}
  }'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.admin_settings (id) values (1) on conflict (id) do nothing;

-- ---------- security events ----------

create table if not exists public.admin_login_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  event text not null default 'success' check (event in ('success', 'failed', 'signout', 'signed_out_device')),
  device text,
  detail text,
  created_at timestamptz not null default now()
);

-- ---------- triggers ----------

drop trigger if exists leads_updated_at on public.leads;
create trigger leads_updated_at before update on public.leads for each row execute function public.set_updated_at();

drop trigger if exists projects_updated_at on public.projects;
create trigger projects_updated_at before update on public.projects for each row execute function public.set_updated_at();

drop trigger if exists social_posts_updated_at on public.social_posts;
create trigger social_posts_updated_at before update on public.social_posts for each row execute function public.set_updated_at();

drop trigger if exists site_content_updated_at on public.site_content;
create trigger site_content_updated_at before update on public.site_content for each row execute function public.set_updated_at();

drop trigger if exists admin_settings_updated_at on public.admin_settings;
create trigger admin_settings_updated_at before update on public.admin_settings for each row execute function public.set_updated_at();

-- ---------- row level security ----------

alter table public.leads enable row level security;
alter table public.projects enable row level security;
alter table public.social_posts enable row level security;
alter table public.site_content enable row level security;
alter table public.admin_settings enable row level security;
alter table public.admin_login_events enable row level security;

drop policy if exists "leads_admin_all" on public.leads;
create policy "leads_admin_all" on public.leads
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "projects_admin_all" on public.projects;
create policy "projects_admin_all" on public.projects
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "social_posts_admin_all" on public.social_posts;
create policy "social_posts_admin_all" on public.social_posts
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "site_content_read_all" on public.site_content;
create policy "site_content_read_all" on public.site_content
  for select using (true);

drop policy if exists "site_content_admin_write" on public.site_content;
create policy "site_content_admin_write" on public.site_content
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin_settings_admin_all" on public.admin_settings;
create policy "admin_settings_admin_all" on public.admin_settings
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin_login_events_admin_all" on public.admin_login_events;
create policy "admin_login_events_admin_all" on public.admin_login_events
  for all using (public.is_admin()) with check (public.is_admin());

-- ---------- grants ----------

grant select on public.site_content to anon;
grant select on public.public_settings to anon;

-- ---------- realtime ----------

do $$
begin
  alter publication supabase_realtime add table public.leads;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.projects;
exception when duplicate_object then null;
end $$;

-- ---------- default website content ----------

insert into public.site_content (kind, title, subtitle, body, sort_order)
select * from (values
  ('services', 'Custom Websites', 'Fast, mobile-first business websites', 'Design, build and launch a website that loads fast and turns visitors into enquiries.', 1),
  ('services', 'Business Apps', 'Apps that replace spreadsheets and WhatsApp chaos', 'Customer and internal apps built around how your business actually works.', 2),
  ('services', 'Social Media', 'Content, calendars and approvals', 'Monthly content plans, reels and reports, approved through your portal.', 3),
  ('services', 'SEO & Growth', 'Be found by the right customers', 'Technical SEO, local search and content that compounds over time.', 4),
  ('testimonials', 'Glow by Parveen', 'Handmade skincare, Mumbai', 'The portal makes approvals and invoices simple. We always know what is happening next.', 1),
  ('testimonials', 'Blue Miror', 'Salon and studio, Hyderabad', 'Clear updates, calm communication and work that looks expensive.', 2),
  ('faqs', 'How do payments work?', '', 'Invoices are paid by UPI. Scan the QR in your portal and the owner marks it paid after checking the bank.', 1),
  ('faqs', 'How do I approve content?', '', 'Open Calendar in your portal, tap a post and choose Approve or Ask for change.', 2)
) as seed(kind, title, subtitle, body, sort_order)
where not exists (select 1 from public.site_content);

