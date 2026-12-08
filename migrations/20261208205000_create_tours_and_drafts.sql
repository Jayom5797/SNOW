-- create tours and drafts
--
-- Access model:
--   tours        creators read and manage their own tours. Anonymous readers get nothing
--                here: published tours reach viewers through immutable versions, added with
--                the publishing migration.
--   tour_drafts  one working copy per tour, owner only. The content is one JSON document
--                (see shared/tour-schema.js). Every save bumps `revision`, and the client
--                saves with "where revision = the one I loaded", so two tabs cannot silently
--                overwrite each other.
-- A tour is created together with its first draft by create_tour(), so a tour never exists
-- without a draft. The draft is pinned to the repository's latest finished snapshot.

-- Tours --------------------------------------------------------------------------------

create table public.tours (
  id            uuid primary key default gen_random_uuid(),
  owner_id      text not null default auth.uid() references auth."user"(id) on delete cascade,
  repository_id uuid not null references public.repositories(id) on delete cascade,
  title         text not null check (length(btrim(title)) between 1 and 120),
  -- Stable part of the share URL. Random, so a private tour's address cannot be guessed.
  slug          text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  visibility    text not null default 'private' check (visibility in ('private', 'unlisted', 'public')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index tours_owner_updated_idx on public.tours (owner_id, updated_at desc);
create index tours_repository_idx on public.tours (repository_id);

alter table public.tours enable row level security;

create policy "tours_select_own" on public.tours for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "tours_insert_own" on public.tours for insert
  to authenticated with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.repositories r where r.id = repository_id and r.owner_id = (select auth.uid()))
  );
create policy "tours_update_own" on public.tours for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "tours_delete_own" on public.tours for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, delete on public.tours to authenticated;
-- Column grants keep the owner, repository, slug and timestamps out of the creator's reach.
grant insert (repository_id, title) on public.tours to authenticated;
grant update (title, visibility) on public.tours to authenticated;

-- Drafts -------------------------------------------------------------------------------

create table public.tour_drafts (
  id          uuid primary key default gen_random_uuid(),
  tour_id     uuid not null unique references public.tours(id) on delete cascade,
  owner_id    text not null default auth.uid() references auth."user"(id) on delete cascade,
  snapshot_id uuid not null references public.snapshots(id),
  content     jsonb not null default '{"schema": 1, "scenes": []}'::jsonb
              check (
                jsonb_typeof(content) = 'object'
                and content ->> 'schema' = '1'
                and jsonb_typeof(content -> 'scenes') = 'array'
                and pg_column_size(content) <= 524288
              ),
  revision    integer not null default 1,
  updated_at  timestamptz not null default now()
);

create index tour_drafts_owner_idx on public.tour_drafts (owner_id);
create index tour_drafts_snapshot_idx on public.tour_drafts (snapshot_id);

alter table public.tour_drafts enable row level security;

create policy "tour_drafts_select_own" on public.tour_drafts for select
  to authenticated using ((select auth.uid()) = owner_id);
-- A draft belongs to a tour the caller owns and is pinned to a snapshot of that tour's repository.
create policy "tour_drafts_insert_own" on public.tour_drafts for insert
  to authenticated with check (
    (select auth.uid()) = owner_id
    and exists (
      select 1
      from public.tours t
      join public.snapshots s on s.repository_id = t.repository_id
      where t.id = tour_id
        and t.owner_id = (select auth.uid())
        and s.id = snapshot_id
        and s.owner_id = (select auth.uid())
    )
  );
create policy "tour_drafts_update_own" on public.tour_drafts for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

grant select on public.tour_drafts to authenticated;
grant insert (tour_id, snapshot_id, content) on public.tour_drafts to authenticated;
-- Only the content changes after creation. The snapshot a draft is pinned to is fixed.
grant update (content) on public.tour_drafts to authenticated;

-- Every save increments the revision. The client cannot set it.
create function public.tour_drafts_before_update() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end;
$$;

create trigger tour_drafts_before_update
  before update on public.tour_drafts
  for each row execute function public.tour_drafts_before_update();

-- A save also moves the tour to the top of the owner's list. The creator has no grant on
-- tours.updated_at, so this runs with the table owner's rights. It touches one row, found
-- by the draft's own tour_id, which row-level security already tied to the caller.
create function public.tour_drafts_after_update() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.tours set updated_at = now() where id = new.tour_id;
  return null;
end;
$$;

revoke all on function public.tour_drafts_after_update() from public;

create trigger tour_drafts_after_update
  after update on public.tour_drafts
  for each row execute function public.tour_drafts_after_update();

-- Creating a tour ------------------------------------------------------------------------

-- Runs with the caller's rights, so row-level security decides which repository and which
-- snapshot the caller may use. Returns the new tour's id.
create function public.create_tour(p_repository_id uuid, p_title text) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_snapshot uuid;
  v_tour uuid;
begin
  select s.id into v_snapshot
  from public.snapshots s
  where s.repository_id = p_repository_id and s.status = 'ready'
  order by s.completed_at desc nulls last
  limit 1;

  if v_snapshot is null then
    raise exception 'no_ready_snapshot' using errcode = 'P0001', hint = 'Import the repository first.';
  end if;

  insert into public.tours (repository_id, title) values (p_repository_id, btrim(p_title)) returning id into v_tour;
  insert into public.tour_drafts (tour_id, snapshot_id) values (v_tour, v_snapshot);
  return v_tour;
end;
$$;

revoke all on function public.create_tour(uuid, text) from public;
grant execute on function public.create_tour(uuid, text) to authenticated;
