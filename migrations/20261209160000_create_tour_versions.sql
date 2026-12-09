-- create tour versions (publishing)
--
-- Publishing copies a tour into an immutable version: the scenes, every diagram they use, each
-- recording's facts, each transcript, and the facts of every code file the diagrams point at.
-- Because everything is copied, editing the draft, the diagram library, or a recording later
-- never changes what viewers see. Viewers have no account, so they never read tables: they call
-- get_published_tour(slug), which answers only for tours whose visibility is unlisted or public.
-- Slugs are random, so an unlisted tour can't be found by guessing or listing.
create table public.tour_versions (
  id             uuid primary key default gen_random_uuid(),
  tour_id        uuid not null references public.tours(id) on delete cascade,
  owner_id       text not null references auth."user"(id) on delete cascade,
  version        integer not null check (version >= 1),
  draft_revision integer not null,
  title          text not null,
  content        jsonb not null check (jsonb_typeof(content) = 'object' and pg_column_size(content) <= 1048576),
  created_at     timestamptz not null default now(),
  unique (tour_id, version)
);
create index tour_versions_owner_idx on public.tour_versions (owner_id, created_at desc);
alter table public.tour_versions enable row level security;
-- The owner can read their versions. Nobody can insert, update or delete through the Data API:
-- versions are created by publish_tour() and removed only when their tour is deleted.
create policy "tour_versions_select_own" on public.tour_versions for select
  to authenticated using ((select auth.uid()) = owner_id);
grant select on public.tour_versions to authenticated;
create function public.tour_versions_immutable() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'version_is_immutable' using errcode = 'P0001', hint = 'A published version cannot be changed.';
end;
$$;
create trigger tour_versions_no_update
  before update on public.tour_versions
  for each row execute function public.tour_versions_immutable();

-- Publishing -------------------------------------------------------------------------------------
-- Runs with elevated rights so it can build the version from the owner's own rows without handing
-- out insert rights. Every read is limited to rows the caller owns (auth.uid()). Returns
-- { version, slug, visibility }.
create function public.publish_tour(p_tour_id uuid, p_visibility text) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user text := (select auth.uid());
  v_tour record;
  v_draft record;
  v_scene jsonb;
  v_node jsonb;
  v_ref jsonb;
  v_diagram record;
  v_recording record;
  v_transcript record;
  v_file record;
  v_diagrams jsonb := '{}'::jsonb;
  v_recordings jsonb := '{}'::jsonb;
  v_transcripts jsonb := '{}'::jsonb;
  v_files jsonb := '{}'::jsonb;
  v_content jsonb;
  v_next integer;
begin
  if v_user is null then
    raise exception 'sign_in_required' using errcode = 'P0001';
  end if;
  if p_visibility not in ('unlisted', 'public') then
    raise exception 'bad_visibility' using errcode = 'P0001', hint = 'Choose unlisted or public.';
  end if;
  select * into v_tour from public.tours where id = p_tour_id and owner_id = v_user;
  if not found then
    raise exception 'tour_not_found' using errcode = 'P0001';
  end if;
  select * into v_draft from public.tour_drafts where tour_id = p_tour_id and owner_id = v_user;
  if not found then
    raise exception 'tour_not_found' using errcode = 'P0001';
  end if;
  if jsonb_array_length(v_draft.content -> 'scenes') = 0 then
    raise exception 'no_scenes' using errcode = 'P0001', hint = 'Add at least one scene before publishing.';
  end if;

  for v_scene in select value from jsonb_array_elements(v_draft.content -> 'scenes') loop
    -- the scene's diagram, copied whole
    if v_scene ->> 'diagram_id' is not null and not (v_diagrams ? (v_scene ->> 'diagram_id')) then
      select id, name, snapshot_id, content into v_diagram
      from public.diagrams where id = (v_scene ->> 'diagram_id')::uuid and owner_id = v_user;
      if not found then
        raise exception 'diagram_missing' using errcode = 'P0001', hint = 'A scene points at a diagram that no longer exists.';
      end if;
      v_diagrams := v_diagrams || jsonb_build_object(v_diagram.id::text, jsonb_build_object('name', v_diagram.name, 'snapshot_id', v_diagram.snapshot_id, 'content', v_diagram.content));
      -- the facts of every file the diagram points at (never the code itself)
      for v_node in select value from jsonb_array_elements(v_diagram.content -> 'nodes') loop
        for v_ref in select value from jsonb_array_elements(v_node -> 'references') loop
          if not (v_files ? (v_diagram.snapshot_id::text || ':' || (v_ref ->> 'path'))) then
            select path, language, support_level, size_bytes, line_count into v_file
            from public.snapshot_files where snapshot_id = v_diagram.snapshot_id and path = (v_ref ->> 'path') and owner_id = v_user;
            if found then
              v_files := v_files || jsonb_build_object(v_diagram.snapshot_id::text || ':' || v_file.path, jsonb_build_object('language', v_file.language, 'support_level', v_file.support_level, 'size_bytes', v_file.size_bytes, 'line_count', v_file.line_count));
            end if;
          end if;
        end loop;
      end loop;
    end if;
    -- the scene's recording and transcript
    if v_scene -> 'recording' is not null and jsonb_typeof(v_scene -> 'recording') = 'object' and not (v_recordings ? (v_scene -> 'recording' ->> 'id')) then
      select id, kind, mime, duration_ms, status into v_recording
      from public.recordings where id = (v_scene -> 'recording' ->> 'id')::uuid and owner_id = v_user;
      if not found or v_recording.status <> 'ready' then
        raise exception 'recording_not_ready' using errcode = 'P0001', hint = 'A scene has a recording that is missing or not finished uploading.';
      end if;
      v_recordings := v_recordings || jsonb_build_object(v_recording.id::text, jsonb_build_object('kind', v_recording.kind, 'mime', v_recording.mime, 'duration_ms', v_recording.duration_ms));
      select segments into v_transcript from public.transcripts where recording_id = v_recording.id and owner_id = v_user;
      if found then
        v_transcripts := v_transcripts || jsonb_build_object(v_recording.id::text, v_transcript.segments);
      end if;
    end if;
  end loop;

  v_content := jsonb_build_object('tour', v_draft.content, 'diagrams', v_diagrams, 'recordings', v_recordings, 'transcripts', v_transcripts, 'files', v_files);
  if pg_column_size(v_content) > 1048576 then
    raise exception 'tour_too_large' using errcode = 'P0001', hint = 'This tour is too large to publish.';
  end if;
  select coalesce(max(version), 0) + 1 into v_next from public.tour_versions where tour_id = p_tour_id;
  insert into public.tour_versions (tour_id, owner_id, version, draft_revision, title, content)
  values (p_tour_id, v_user, v_next, v_draft.revision, v_tour.title, v_content);
  update public.tours set visibility = p_visibility where id = p_tour_id;
  return jsonb_build_object('version', v_next, 'slug', v_tour.slug, 'visibility', p_visibility);
end;
$$;
revoke all on function public.publish_tour(uuid, text) from public;
grant execute on function public.publish_tour(uuid, text) to authenticated;

-- What a viewer reads -------------------------------------------------------------------------------
-- The newest version of a tour, if the tour is unlisted or public. Private tours, unknown slugs
-- and tours with no version all answer null, so a viewer can't tell them apart.
create function public.get_published_tour(p_slug text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('title', v.title, 'slug', t.slug, 'visibility', t.visibility, 'version', v.version, 'published_at', v.created_at, 'content', v.content)
  from public.tours t
  join public.tour_versions v on v.tour_id = t.id
  where t.slug = p_slug and t.visibility in ('unlisted', 'public')
  order by v.version desc
  limit 1;
$$;
revoke all on function public.get_published_tour(text) from public;
grant execute on function public.get_published_tour(text) to anon, authenticated;

-- For the API's media and file routes: is this recording (or this code file) part of the newest
-- published version of this tour? If so, whose is it, and which stored object is it.
create function public.published_media_info(p_slug text, p_recording_id uuid) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('owner_id', v.owner_id, 'kind', v.content -> 'recordings' -> p_recording_id::text ->> 'kind', 'mime', v.content -> 'recordings' -> p_recording_id::text ->> 'mime')
  from public.tours t
  join public.tour_versions v on v.tour_id = t.id
  where t.slug = p_slug and t.visibility in ('unlisted', 'public')
    and (v.content -> 'recordings') ? p_recording_id::text
  order by v.version desc
  limit 1;
$$;
revoke all on function public.published_media_info(text, uuid) from public;
grant execute on function public.published_media_info(text, uuid) to anon, authenticated;

create function public.published_file_info(p_slug text, p_path text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('snapshot_id', d.value ->> 'snapshot_id', 'language', f.value ->> 'language', 'line_count', (f.value ->> 'line_count')::integer)
  from public.tours t
  join lateral (select * from public.tour_versions where tour_id = t.id order by version desc limit 1) v on true
  cross join lateral jsonb_each(v.content -> 'diagrams') d
  join lateral (select value from jsonb_each(v.content -> 'files') where key = (d.value ->> 'snapshot_id') || ':' || p_path) f on true
  where t.slug = p_slug and t.visibility in ('unlisted', 'public')
  limit 1;
$$;
revoke all on function public.published_file_info(text, text) from public;
grant execute on function public.published_file_info(text, text) to anon, authenticated;

-- Is a recording part of any published version? The API keeps such recordings in storage even
-- when the creator deletes or replaces them in the draft, so a published tour keeps playing.
create function public.recording_is_published(p_recording_id uuid) returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (select 1 from public.tour_versions v where (v.content -> 'recordings') ? p_recording_id::text);
$$;
revoke all on function public.recording_is_published(uuid) from public;
grant execute on function public.recording_is_published(uuid) to authenticated;