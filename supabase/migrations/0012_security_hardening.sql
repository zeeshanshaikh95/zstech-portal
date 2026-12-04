-- Security hardening: protect profile fields, tighten private settings, harden signup trigger.

-- 1) Tighten profile field protection.
create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  allow_pw_change text;
begin
  -- Service role / backend operations have no auth.uid(); allow them.
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  if new.role is distinct from old.role then
    raise exception 'You cannot change this field';
  end if;
  if new.referral_code is distinct from old.referral_code then
    raise exception 'You cannot change this field';
  end if;
  if new.force_logout_at is distinct from old.force_logout_at then
    raise exception 'You cannot change this field';
  end if;
  if new.notes is distinct from old.notes then
    raise exception 'You cannot change this field';
  end if;
  if new.services is distinct from old.services then
    raise exception 'You cannot change this field';
  end if;
  if new.email is distinct from old.email then
    raise exception 'You cannot change this field';
  end if;
  if new.created_at is distinct from old.created_at then
    raise exception 'You cannot change this field';
  end if;
  if new.must_change_password is distinct from old.must_change_password then
    allow_pw_change := current_setting('app.allow_password_change', true);
    if not (allow_pw_change = 'true' and old.must_change_password = true and new.must_change_password = false) then
      raise exception 'You cannot change this field';
    end if;
  end if;

  return new;
end;
$$;

-- 2) complete_password_change must set the local flag before updating.
create or replace function public.complete_password_change()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform set_config('app.allow_password_change', 'true', true);
  update public.profiles
  set must_change_password = false
  where id = auth.uid();
end;
$$;

-- 3) Private settings should not be readable by any arbitrary authenticated user.
drop policy if exists "private_settings_read_auth" on public.private_settings;
create policy "private_settings_read_auth" on public.private_settings
  for select using (public.is_admin() or public.is_ready_client());

-- 4) Harden new-user trigger: never trust role or must_change_password=false from metadata.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_business text;
  v_phone text;
  v_code text;
begin
  v_name := coalesce(new.raw_user_meta_data->>'full_name', '');
  v_business := coalesce(new.raw_user_meta_data->>'business_name', '');
  v_phone := new.raw_user_meta_data->>'phone';
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.profiles (id, role, full_name, business_name, email, phone, must_change_password, referral_code)
  values (new.id, 'client', v_name, v_business, new.email, v_phone, true, v_code)
  on conflict (id) do nothing;

  insert into public.chat_threads (client_id) values (new.id) on conflict (client_id) do nothing;

  return new;
end;
$$;
