-- made voices
--
-- A creator can have the narration of a scene read by a speech service (Amazon Polly) instead of recording it. The worker stores the
-- result like any recording: one row in `recordings` (kind 'audio'), the file in S3 under recordings/<owner>/<id>. Polly's audio is
-- MP3, so 'audio/mpeg' joins the allowed types. Only the worker makes such a row (the browser's upload route still accepts only
-- WebM and MP4 audio), and the tour marks the scene as made by a voice service (`voice` on the scene).
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.recordings'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%mime%'
  loop
    execute format('alter table public.recordings drop constraint %I', c.conname);
  end loop;
end
$$;
alter table public.recordings add constraint recordings_mime_check check (mime in ('audio/webm', 'audio/mp4', 'audio/mpeg', 'video/webm', 'video/mp4', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'));
alter table public.recordings add constraint recordings_kind_mime_check check (
  (kind = 'audio' and mime like 'audio/%') or (kind = 'video' and mime like 'video/%') or (kind = 'image' and mime like 'image/%')
);

-- The new kind of job.
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.jobs'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%import_repo%'
  loop
    execute format('alter table public.jobs drop constraint %I', c.conname);
  end loop;
end
$$;
alter table public.jobs add constraint jobs_type_check check (type in ('import_repo', 'transcribe_scene', 'run_agent', 'check_changes', 'synthesize_scene'));
