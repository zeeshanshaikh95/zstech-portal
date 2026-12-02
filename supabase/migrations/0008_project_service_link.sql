-- Link a project to the client-portal service it controls.

alter table public.projects add column if not exists service_id uuid references public.services(id) on delete set null;

create index if not exists projects_service_id_idx on public.projects(service_id);
