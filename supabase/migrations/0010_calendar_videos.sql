-- Delivered videos for content calendar posts.
-- The video file itself lives in Cloudinary. Only the delivery metadata is stored here.
alter table public.calendar_posts
  add column if not exists video_url text,
  add column if not exists video_public_id text,
  add column if not exists video_original_name text,
  add column if not exists video_bytes bigint,
  add column if not exists video_duration numeric,
  add column if not exists instagram_caption text;

comment on column public.calendar_posts.video_url is 'Cloudinary secure_url for the delivered video. Original file, no transformation.';
comment on column public.calendar_posts.instagram_caption is 'Ready-to-post Instagram caption shown to the client below the delivered video.';
