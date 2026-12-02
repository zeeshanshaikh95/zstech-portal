-- Amount still due on an invoice, shown to the client with a UPI pay button.

alter table public.invoices add column if not exists due_amount numeric(12,2) not null default 0;

update public.invoices
set due_amount = case when status = 'paid' then 0 else amount end
where due_amount = 0;
