-- Multiple client-uploaded videos for calendar posts (max 15 per post).
create table if not exists public.calendar_post_client_videos (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.calendar_posts(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  video_url text not null,
  video_public_id text,
  video_original_name text,
  video_bytes bigint,
  video_duration numeric,
  created_at timestamptz not null default now()
);

create index if not exists calendar_post_client_videos_post_id_idx on public.calendar_post_client_videos(post_id);
create index if not exists calendar_post_client_videos_client_id_idx on public.calendar_post_client_videos(client_id);

alter table public.calendar_post_client_videos enable row level security;

drop policy if exists "calendar_post_client_videos_read_own_or_admin" on public.calendar_post_client_videos;
create policy "calendar_post_client_videos_read_own_or_admin" on public.calendar_post_client_videos
  for select using (public.is_admin() or (client_id = auth.uid() and public.is_ready_client()));

drop policy if exists "calendar_post_client_videos_admin_write" on public.calendar_post_client_videos;
create policy "calendar_post_client_videos_admin_write" on public.calendar_post_client_videos
  for all using (public.is_admin()) with check (public.is_admin());

-- Replace single-video RPC with multi-video RPC (keeps same name/signature).
create or replace function public.client_upload_calendar_video(
  p_post_id uuid,
  p_video_url text,
  p_video_public_id text default null,
  p_video_original_name text default null,
  p_video_bytes bigint default null,
  p_video_duration numeric default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_client uuid;
  v_count int;
begin
  if not public.is_ready_client() then
    raise exception 'Not allowed';
  end if;
  if p_video_url is null or btrim(p_video_url) = '' then
    raise exception 'Video URL is required';
  end if;

  select client_id into v_client
  from public.calendar_posts
  where id = p_post_id and client_id = auth.uid();

  if not found then
    raise exception 'Post not found';
  end if;

  select count(*) into v_count
  from public.calendar_post_client_videos
  where post_id = p_post_id and client_id = auth.uid();

  if v_count >= 15 then
    raise exception 'You can upload up to 15 videos for this post.';
  end if;

  insert into public.calendar_post_client_videos (
    post_id,
    client_id,
    video_url,
    video_public_id,
    video_original_name,
    video_bytes,
    video_duration
  ) values (
    p_post_id,
    auth.uid(),
    btrim(p_video_url),
    nullif(btrim(coalesce(p_video_public_id, '')), ''),
    nullif(btrim(coalesce(p_video_original_name, '')), ''),
    p_video_bytes,
    p_video_duration
  );
end;
$$;

grant execute on function public.client_upload_calendar_video(uuid, text, text, text, bigint, numeric) to authenticated;