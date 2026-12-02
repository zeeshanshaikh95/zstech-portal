-- Realtime profile updates let the client app react immediately when admin logs it out.

do $$
begin
  alter publication supabase_realtime add table public.profiles;
exception when duplicate_object then null;
end $$;
