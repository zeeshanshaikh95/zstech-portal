-- Link invoices to projects so the project screen can show its invoices.

alter table public.invoices add column if not exists project_id uuid references public.projects(id) on delete set null;

create index if not exists invoices_project_id_idx on public.invoices(project_id);

-- For clients that have exactly one project, attach their existing unlinked invoices to it.
update public.invoices i
set project_id = p.id
from public.projects p
where p.client_id = i.client_id
  and i.project_id is null
  and (select count(*) from public.projects p2 where p2.client_id = i.client_id) = 1;
