-- Allow clients to edit title and Instagram caption on their own calendar posts.
create or replace function public.client_update_calendar_post(
  p_post_id uuid,
  p_title text,
  p_instagram_caption text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_note text;
  v_match text[];
  v_video jsonb;
  v_clean_note text;
  v_new_note text;
begin
  if not public.is_ready_client() then
    raise exception 'Not allowed';
  end if;

  if p_title is null or btrim(p_title) = '' then
    raise exception 'Title is required';
  end if;

  select admin_note
  into v_note
  from public.calendar_posts
  where id = p_post_id and client_id = auth.uid();

  if not found then
    raise exception 'Post not found';
  end if;

  v_new_note := v_note;
  v_match := regexp_match(coalesce(v_note, ''), '\[ZS-VIDEO\]([\s\S]*?)\[/ZS-VIDEO\]');
  if v_match is not null then
    begin
      v_video := v_match[1]::jsonb;
      v_video := jsonb_set(v_video, '{instagram_caption}', to_jsonb(nullif(btrim(coalesce(p_instagram_caption, '')), '')), true);
      v_clean_note := btrim(regexp_replace(coalesce(v_note, ''), '\[ZS-VIDEO\][\s\S]*?\[/ZS-VIDEO\]', '', 'g'));
      v_new_note := case
        when v_clean_note = '' then '[ZS-VIDEO]' || v_video::text || '[/ZS-VIDEO]'
        else v_clean_note || E'\n\n[ZS-VIDEO]' || v_video::text || '[/ZS-VIDEO]'
      end;
    exception when others then
      v_new_note := v_note;
    end;
  end if;

  update public.calendar_posts
  set
    title = btrim(p_title),
    instagram_caption = nullif(btrim(coalesce(p_instagram_caption, '')), ''),
    admin_note = v_new_note,
    updated_at = now()
  where id = p_post_id and client_id = auth.uid();

  if not found then
    raise exception 'Post not found';
  end if;
end;
$$;

grant execute on function public.client_update_calendar_post(uuid, text, text) to authenticated;
