-- create recording annotations (pointer, clicks and pen)
--
-- While recording a scene the presenter can point with the mouse, click, and draw on the
-- diagram. The browser records those as a compact list of timed events (positions are fractions
-- of the stage, so they replay at any size), and the player draws them in step with the
-- narration. One row per recording, owner only; publishing copies it into the version, like the
-- transcript. Versions may now be up to 3 MB, because of this data.
create table public.recording_annotations (
  id           uuid primary key default gen_random_uuid(),
  owner_id     text not null default auth.uid() references auth."user"(id) on delete cascade,
  recording_id uuid not null unique references public.recordings(id) on delete cascade,
  data         jsonb not null
               check (jsonb_typeof(data) = 'object' and jsonb_typeof(data -> 'events') = 'array' and pg_column_size(data) <= 524288),
  created_at   timestamptz not null default now()
);
create index recording_annotations_owner_idx on public.recording_annotations (owner_id);
alter table public.recording_annotations enable row level security;
create policy "recording_annotations_select_own" on public.recording_annotations for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "recording_annotations_insert_own" on public.recording_annotations for insert
  to authenticated with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.recordings r where r.id = recording_id and r.owner_id = (select auth.uid()))
  );
create policy "recording_annotations_delete_own" on public.recording_annotations for delete
  to authenticated using ((select auth.uid()) = owner_id);
grant select, delete on public.recording_annotations to authenticated;
grant insert (recording_id, data) on public.recording_annotations to authenticated;

alter table public.tour_versions drop constraint tour_versions_content_check;
alter table public.tour_versions add constraint tour_versions_content_check check (jsonb_typeof(content) = 'object' and pg_column_size(content) <= 3145728);

-- Publishing now copies the annotations of each recording too.
create or replace function public.publish_tour(p_tour_id uuid, p_visibility text) returns jsonb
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
  v_annotations jsonb := '{}'::jsonb;
  v_annotation record;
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
      select data into v_annotation from public.recording_annotations where recording_id = v_recording.id and owner_id = v_user;
      if found then
        v_annotations := v_annotations || jsonb_build_object(v_recording.id::text, v_annotation.data);
      end if;
    end if;
  end loop;

  v_content := jsonb_build_object('tour', v_draft.content, 'diagrams', v_diagrams, 'recordings', v_recordings, 'transcripts', v_transcripts, 'annotations', v_annotations, 'files', v_files);
  if pg_column_size(v_content) > 3145728 then
    raise exception 'tour_too_large' using errcode = 'P0001', hint = 'This tour is too large to publish.';
  end if;
  select coalesce(max(version), 0) + 1 into v_next from public.tour_versions where tour_id = p_tour_id;
  insert into public.tour_versions (tour_id, owner_id, version, draft_revision, title, content)
  values (p_tour_id, v_user, v_next, v_draft.revision, v_tour.title, v_content);
  update public.tours set visibility = p_visibility where id = p_tour_id;
  return jsonb_build_object('version', v_next, 'slug', v_tour.slug, 'visibility', p_visibility);
end;
$$;
