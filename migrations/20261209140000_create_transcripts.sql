-- create transcripts
--
-- The text of one scene recording. The worker writes a row (as service_role) after Amazon
-- Transcribe has run: `words` holds every word with its start and end in milliseconds and is
-- never edited, because highlights are timed from it. `segments` holds the same text in sentence
-- sized pieces, and the creator may correct the wording of a segment (not its timing).
-- Owner only. Anonymous viewers get a published copy later (task 13).
create table public.transcripts (
  id           uuid primary key default gen_random_uuid(),
  owner_id     text not null references auth."user"(id) on delete cascade,
  recording_id uuid not null unique references public.recordings(id) on delete cascade,
  language     text not null default 'en' check (language ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  -- "local-test" marks the placeholder words produced on a developer machine.
  engine       text not null check (engine in ('transcribe', 'local-test')),
  words        jsonb not null check (jsonb_typeof(words) = 'array' and pg_column_size(words) <= 524288),
  segments     jsonb not null check (jsonb_typeof(segments) = 'array' and pg_column_size(segments) <= 262144),
  edited       boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index transcripts_owner_idx on public.transcripts (owner_id);
alter table public.transcripts enable row level security;
create policy "transcripts_select_own" on public.transcripts for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "transcripts_update_own" on public.transcripts for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
grant select on public.transcripts to authenticated;
-- Only the wording of the segments can be corrected. The worker (service_role) does the rest.
grant update (segments) on public.transcripts to authenticated;
-- A correction marks the transcript as edited and keeps each segment's timing: only the text
-- may differ, and the segment count and times must stay the same.
create function public.transcripts_before_update() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  i integer;
begin
  if jsonb_array_length(new.segments) <> jsonb_array_length(old.segments) then
    raise exception 'segments_changed' using errcode = 'P0001', hint = 'Only the wording of a segment can be corrected.';
  end if;
  for i in 0 .. jsonb_array_length(old.segments) - 1 loop
    if (new.segments -> i -> 'start_ms') is distinct from (old.segments -> i -> 'start_ms')
       or (new.segments -> i -> 'end_ms') is distinct from (old.segments -> i -> 'end_ms') then
      raise exception 'segments_changed' using errcode = 'P0001', hint = 'Only the wording of a segment can be corrected.';
    end if;
    if jsonb_typeof(new.segments -> i -> 'text') is distinct from 'string'
       or length(btrim(new.segments -> i ->> 'text')) = 0
       or length(new.segments -> i ->> 'text') > 2000 then
      raise exception 'bad_segment_text' using errcode = 'P0001', hint = 'Each segment needs 1 to 2000 characters.';
    end if;
  end loop;
  new.edited := true;
  new.updated_at := now();
  return new;
end;
$$;
create trigger transcripts_before_update
  before update on public.transcripts
  for each row execute function public.transcripts_before_update();