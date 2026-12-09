-- create recordings
--
-- One row per recorded scene take: who owns it, which tour and scene it belongs to, what kind
-- of file it is, and whether the upload finished. The audio or video itself lives in S3 under
-- recordings/<owner>/<id>, never in the database. The API creates the row (as the user), hands
-- the browser a short-lived upload address, and marks the row ready after it has checked the
-- stored object. Owner only: anonymous viewers get published copies later (task 13).
create table public.recordings (
  id          uuid primary key default gen_random_uuid(),
  owner_id    text not null default auth.uid() references auth."user"(id) on delete cascade,
  tour_id     uuid not null references public.tours(id) on delete cascade,
  scene_key   text not null check (scene_key ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  kind        text not null check (kind in ('audio', 'video')),
  mime        text not null check (mime in ('audio/webm', 'audio/mp4', 'video/webm', 'video/mp4')),
  status      text not null default 'pending' check (status in ('pending', 'ready')),
  size_bytes  integer check (size_bytes between 1 and 67108864),
  duration_ms integer check (duration_ms between 0 and 300000),
  created_at  timestamptz not null default now(),
  check (status = 'pending' or (size_bytes is not null and duration_ms is not null)),
  check ((kind = 'audio' and mime like 'audio/%') or (kind = 'video' and mime like 'video/%'))
);
create index recordings_owner_idx on public.recordings (owner_id, created_at desc);
create index recordings_tour_idx on public.recordings (tour_id);
alter table public.recordings enable row level security;
create policy "recordings_select_own" on public.recordings for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "recordings_insert_own" on public.recordings for insert
  to authenticated with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.tours t where t.id = tour_id and t.owner_id = (select auth.uid()))
  );
create policy "recordings_update_own" on public.recordings for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "recordings_delete_own" on public.recordings for delete
  to authenticated using ((select auth.uid()) = owner_id);
grant select, delete on public.recordings to authenticated;
grant insert (tour_id, scene_key, kind, mime) on public.recordings to authenticated;
-- Only the upload result changes after creation.
grant update (status, size_bytes, duration_ms) on public.recordings to authenticated;
-- At most 200 recordings per user, so a loop of "start" calls can't fill the bucket with rows.
create function public.recordings_before_insert() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.recordings r where r.owner_id = new.owner_id) >= 200 then
    raise exception 'too_many_recordings' using errcode = 'P0001', hint = 'Delete recordings you no longer use.';
  end if;
  return new;
end;
$$;
create trigger recordings_before_insert
  before insert on public.recordings
  for each row execute function public.recordings_before_insert();