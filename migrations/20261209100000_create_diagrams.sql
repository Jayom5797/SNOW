-- create the diagram library
--
-- A diagram is now its own object, owned by one user and pinned to one snapshot of one
-- repository. Scenes point at a diagram by id (scene.diagram_id), so one diagram can be used by
-- many scenes and tours. Format 1 tours held the diagram inside the scene; this migration moves
-- those diagrams into the library and moves every draft to format 2.
--
-- Access: owner only, like drafts. Anonymous viewers get published copies later, because a
-- published tour freezes its diagrams (task 13), so editing the library never changes a
-- published tour.
-- Diagrams -----------------------------------------------------------------------------------
create table public.diagrams (
  id            uuid primary key default gen_random_uuid(),
  owner_id      text not null default auth.uid() references auth."user"(id) on delete cascade,
  repository_id uuid not null references public.repositories(id) on delete cascade,
  -- Code references are line numbers in this snapshot. Checked at the end of the transaction,
  -- like tour_drafts, so deleting a whole repository still works.
  snapshot_id   uuid not null references public.snapshots(id) deferrable initially deferred,
  name          text not null check (length(btrim(name)) between 1 and 120),
  content       jsonb not null default '{"nodes": [], "edges": []}'::jsonb
                check (
                  jsonb_typeof(content) = 'object'
                  and coalesce(jsonb_typeof(content -> 'nodes'), '') = 'array'
                  and coalesce(jsonb_typeof(content -> 'edges'), '') = 'array'
                  and pg_column_size(content) <= 262144
                ),
  revision      integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index diagrams_owner_idx on public.diagrams (owner_id);
create index diagrams_repository_idx on public.diagrams (repository_id, updated_at desc);
create index diagrams_snapshot_idx on public.diagrams (snapshot_id);
alter table public.diagrams enable row level security;
create policy "diagrams_select_own" on public.diagrams for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "diagrams_insert_own" on public.diagrams for insert
  to authenticated with check (
    (select auth.uid()) = owner_id
    and exists (
      select 1
      from public.snapshots s
      join public.repositories r on r.id = s.repository_id
      where s.id = snapshot_id
        and r.id = repository_id
        and s.owner_id = (select auth.uid())
        and r.owner_id = (select auth.uid())
    )
  );
create policy "diagrams_update_own" on public.diagrams for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "diagrams_delete_own" on public.diagrams for delete
  to authenticated using ((select auth.uid()) = owner_id);
grant select, delete on public.diagrams to authenticated;
grant insert (repository_id, snapshot_id, name, content) on public.diagrams to authenticated;
-- The repository and the snapshot a diagram is pinned to are fixed after creation.
grant update (name, content) on public.diagrams to authenticated;
create function public.diagrams_before_update() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end;
$$;
create trigger diagrams_before_update
  before update on public.diagrams
  for each row execute function public.diagrams_before_update();
-- At most 200 diagrams per repository. Runs as the caller, so it counts the caller's own rows.
create function public.diagrams_before_insert() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.diagrams d where d.repository_id = new.repository_id) >= 200 then
    raise exception 'too_many_diagrams' using errcode = 'P0001', hint = 'A repository can have at most 200 diagrams.';
  end if;
  return new;
end;
$$;
create trigger diagrams_before_insert
  before insert on public.diagrams
  for each row execute function public.diagrams_before_insert();
-- Creating a diagram -------------------------------------------------------------------------
-- Pins the new diagram to the repository's newest finished snapshot. Runs as the caller, so row
-- level security decides which repository may be used. Returns the new id.
create function public.create_diagram(p_repository_id uuid, p_name text, p_content jsonb default '{"nodes": [], "edges": []}'::jsonb) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_snapshot uuid;
  v_id uuid;
begin
  select s.id into v_snapshot
  from public.snapshots s
  where s.repository_id = p_repository_id and s.status = 'ready'
  order by s.completed_at desc nulls last
  limit 1;
  if v_snapshot is null then
    raise exception 'no_ready_snapshot' using errcode = 'P0001', hint = 'Import the repository first.';
  end if;
  insert into public.diagrams (repository_id, snapshot_id, name, content)
  values (p_repository_id, v_snapshot, btrim(p_name), p_content)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.create_diagram(uuid, text, jsonb) from public;
grant execute on function public.create_diagram(uuid, text, jsonb) to authenticated;
-- How many of the caller's scenes use a diagram. Runs as the caller, so it only sees their
-- own drafts.
create function public.diagram_usage(p_diagram_id uuid) returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(jsonb_array_length(jsonb_path_query_array(d.content, '$.scenes[*] ? (@.diagram_id == $id)', jsonb_build_object('id', p_diagram_id::text)))), 0)::integer
  from public.tour_drafts d;
$$;
revoke all on function public.diagram_usage(uuid) from public;
grant execute on function public.diagram_usage(uuid) to authenticated;
-- Moving existing drafts to format 2 -----------------------------------------------------------
alter table public.tour_drafts drop constraint tour_drafts_content_check;
alter table public.tour_drafts alter column content set default '{"schema": 2, "scenes": []}'::jsonb;
do $$
declare
  d record;
  scene jsonb;
  scenes jsonb;
  new_id uuid;
begin
  for d in
    select td.id, td.owner_id, td.snapshot_id, td.content, t.repository_id
    from public.tour_drafts td
    join public.tours t on t.id = td.tour_id
  loop
    scenes := '[]'::jsonb;
    for scene in select value from jsonb_array_elements(d.content -> 'scenes') loop
      if scene ? 'diagram' then
        if jsonb_array_length(coalesce(scene -> 'diagram' -> 'nodes', '[]'::jsonb)) > 0 then
          insert into public.diagrams (owner_id, repository_id, snapshot_id, name, content)
          values (d.owner_id, d.repository_id, d.snapshot_id, left(coalesce(nullif(btrim(scene ->> 'title'), ''), 'Diagram'), 120), scene -> 'diagram')
          returning id into new_id;
          scene := (scene - 'diagram') || jsonb_build_object('diagram_id', new_id);
        else
          scene := (scene - 'diagram') || jsonb_build_object('diagram_id', null);
        end if;
      end if;
      scenes := scenes || jsonb_build_array(scene);
    end loop;
    update public.tour_drafts set content = jsonb_build_object('schema', 2, 'scenes', scenes) where id = d.id;
  end loop;
end;
$$;
alter table public.tour_drafts add constraint tour_drafts_content_check check (
  jsonb_typeof(content) = 'object'
  and content ->> 'schema' = '2'
  and coalesce(jsonb_typeof(content -> 'scenes'), '') = 'array'
  and pg_column_size(content) <= 524288
);
