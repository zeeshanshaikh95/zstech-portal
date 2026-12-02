-- Admin can force a client to sign out. The client app checks this on load and in realtime.

alter table public.profiles add column if not exists force_logout_at timestamptz;
