-- Client-uploaded videos for calendar posts.
alter table public.calendar_posts
  add column if not exists client_video_url text,
  add column if not exists client_video_public_id text,
  add column if not exists client_video_original_name text,
  add column if not exists client_video_bytes bigint,
  add column if not exists client_video_duration numeric,
  add column if not exists client_video_uploaded_at timestamptz;

comment on column public.calendar_posts.client_video_url is 'Cloudinary secure_url for a video uploaded by the client for this post.';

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
begin
  if not public.is_ready_client() then
    raise exception 'Not allowed';
  end if;
  if p_video_url is null or btrim(p_video_url) = '' then
    raise exception 'Video URL is required';
  end if;

  update public.calendar_posts
  set
    client_video_url = btrim(p_video_url),
    client_video_public_id = nullif(btrim(coalesce(p_video_public_id, '')), ''),
    client_video_original_name = nullif(btrim(coalesce(p_video_original_name, '')), ''),
    client_video_bytes = p_video_bytes,
    client_video_duration = p_video_duration,
    client_video_uploaded_at = now(),
    updated_at = now()
  where id = p_post_id and client_id = auth.uid();

  if not found then
    raise exception 'Post not found';
  end if;
end;
$$;

grant execute on function public.client_upload_calendar_video(uuid, text, text, text, bigint, numeric) to authenticated;
