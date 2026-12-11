-- pictures on a scene
--
-- A creator can lay pictures over a scene's diagram. They are stored exactly like recordings:
-- one row in `recordings` (kind 'image'), the file in S3 under recordings/<owner>/<id>, the same
-- upload and check routes, the same copy into published versions, the same signed address for
-- viewers. So nothing new is needed for viewing a published picture, and a picture that a
-- published version uses is kept in storage when it is removed from the draft.
--
-- Images are kept to PNG, JPG, WebP and GIF (never SVG, which can carry scripts). The size limit
-- of 5 MB and a check of the file's first bytes are enforced by the API when the upload is finished.
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.recordings'::regclass and contype = 'c'
      and (pg_get_constraintdef(oid) like '%kind%' or pg_get_constraintdef(oid) like '%mime%')
  loop
    execute format('alter table public.recordings drop constraint %I', c.conname);
  end loop;
end
$$;
alter table public.recordings add constraint recordings_kind_check check (kind in ('audio', 'video', 'image'));
alter table public.recordings add constraint recordings_mime_check check (mime in ('audio/webm', 'audio/mp4', 'video/webm', 'video/mp4', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'));
alter table public.recordings add constraint recordings_kind_mime_check check (
  (kind = 'audio' and mime like 'audio/%') or (kind = 'video' and mime like 'video/%') or (kind = 'image' and mime like 'image/%')
);
-- Pictures count towards the same limit, so it is higher than it was for recordings alone.
create or replace function public.recordings_before_insert() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.recordings r where r.owner_id = new.owner_id) >= 400 then
    raise exception 'too_many_recordings' using errcode = 'P0001', hint = 'Delete recordings and pictures you no longer use.';
  end if;
  return new;
end;
$$;
-- Publishing also copies the facts of the pictures a scene uses.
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
  v_layer jsonb;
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
    -- pictures laid over the scene: they are stored like recordings, so their facts go in the same place
    if jsonb_typeof(v_scene -> 'layers') = 'array' then
      for v_layer in select value from jsonb_array_elements(v_scene -> 'layers') loop
        if v_layer ->> 'kind' = 'image' and not (v_recordings ? (v_layer ->> 'asset')) then
          select id, kind, mime, status into v_recording
          from public.recordings where id = (v_layer ->> 'asset')::uuid and owner_id = v_user and kind = 'image';
          if not found or v_recording.status <> 'ready' then
            raise exception 'image_not_ready' using errcode = 'P0001', hint = 'A scene has a picture that is missing or not finished uploading.';
          end if;
          v_recordings := v_recordings || jsonb_build_object(v_recording.id::text, jsonb_build_object('kind', v_recording.kind, 'mime', v_recording.mime, 'duration_ms', 0));
        end if;
      end loop;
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
