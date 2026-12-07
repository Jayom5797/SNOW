-- create repositories snapshots and jobs
--
-- Access model:
--   repositories  creators read and manage their own rows.
--   snapshots, snapshot_files, symbols, symbol_edges
--                 creators read their own rows. Only the worker writes them, as
--                 service_role (which bypasses RLS), so there are no write grants.
--   jobs          creators read their own jobs, create a job with only a type and
--                 input, and can only change a job's status to 'cancelled'.
-- Anonymous read of snapshot data used by published tours is added with the
-- tours migration.

-- Repositories --------------------------------------------------------------

create table public.repositories (
  id             uuid primary key default gen_random_uuid(),
  owner_id       text not null default auth.uid() references auth."user"(id) on delete cascade,
  github_owner   text not null check (github_owner ~ '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$'),
  github_name    text not null check (github_name ~ '^[A-Za-z0-9._-]{1,100}$'),
  default_branch text,
  created_at     timestamptz not null default now(),
  unique (owner_id, github_owner, github_name)
);

create index repositories_owner_idx on public.repositories (owner_id);

alter table public.repositories enable row level security;

create policy "repositories_select_own" on public.repositories for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "repositories_insert_own" on public.repositories for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "repositories_update_own" on public.repositories for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "repositories_delete_own" on public.repositories for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, delete on public.repositories to authenticated;
-- Column grants keep the key, owner and timestamps out of the creator's reach.
grant insert (github_owner, github_name) on public.repositories to authenticated;
grant update (default_branch) on public.repositories to authenticated;

-- Snapshots: one imported commit of a repository ------------------------------

create table public.snapshots (
  id            uuid primary key default gen_random_uuid(),
  repository_id uuid not null references public.repositories(id) on delete cascade,
  owner_id      text not null references auth."user"(id) on delete cascade,
  commit_sha    text not null check (commit_sha ~ '^[0-9a-f]{40}$'),
  status        text not null default 'queued'
                check (status in ('queued', 'importing', 'ready', 'failed')),
  file_count    integer not null default 0 check (file_count >= 0),
  total_bytes   bigint not null default 0 check (total_bytes >= 0),
  skipped       jsonb not null default '[]'::jsonb,
  error         text,
  created_at    timestamptz not null default now(),
  completed_at  timestamptz,
  unique (repository_id, commit_sha)
);

create index snapshots_owner_idx on public.snapshots (owner_id);
create index snapshots_repository_idx on public.snapshots (repository_id);

alter table public.snapshots enable row level security;

create policy "snapshots_select_own" on public.snapshots for select
  to authenticated using ((select auth.uid()) = owner_id);

grant select on public.snapshots to authenticated;

-- Files in a snapshot. Contents live in S3 under snapshots/<snapshot_id>/<path>.

create table public.snapshot_files (
  id            bigint generated always as identity primary key,
  snapshot_id   uuid not null references public.snapshots(id) on delete cascade,
  owner_id      text not null references auth."user"(id) on delete cascade,
  path          text not null check (length(path) between 1 and 1024),
  language      text,
  support_level text not null check (support_level in ('deep', 'symbols', 'file')),
  size_bytes    integer not null check (size_bytes >= 0),
  line_count    integer not null default 0 check (line_count >= 0),
  unique (snapshot_id, path)
);

create index snapshot_files_owner_idx on public.snapshot_files (owner_id);

alter table public.snapshot_files enable row level security;

create policy "snapshot_files_select_own" on public.snapshot_files for select
  to authenticated using ((select auth.uid()) = owner_id);

grant select on public.snapshot_files to authenticated;

-- Symbols: functions, classes, methods and modules found in a file ------------

create table public.symbols (
  id             bigint generated always as identity primary key,
  snapshot_id    uuid not null references public.snapshots(id) on delete cascade,
  file_id        bigint not null references public.snapshot_files(id) on delete cascade,
  owner_id       text not null references auth."user"(id) on delete cascade,
  parent_id      bigint references public.symbols(id) on delete cascade,
  name           text not null check (length(name) between 1 and 512),
  qualified_name text not null check (length(qualified_name) between 1 and 2048),
  kind           text not null
                 check (kind in ('module', 'class', 'function', 'method', 'interface', 'type', 'constant', 'other')),
  start_line     integer not null check (start_line >= 1),
  end_line       integer not null,
  check (end_line >= start_line)
);

create index symbols_owner_idx on public.symbols (owner_id);
create index symbols_file_idx on public.symbols (file_id);
create index symbols_snapshot_name_idx on public.symbols (snapshot_id, name);
create index symbols_parent_idx on public.symbols (parent_id);

alter table public.symbols enable row level security;

create policy "symbols_select_own" on public.symbols for select
  to authenticated using ((select auth.uid()) = owner_id);

grant select on public.symbols to authenticated;

-- Edges between symbols. Unresolved references are not stored, so nothing is guessed.

create table public.symbol_edges (
  id             bigint generated always as identity primary key,
  snapshot_id    uuid not null references public.snapshots(id) on delete cascade,
  owner_id       text not null references auth."user"(id) on delete cascade,
  from_symbol_id bigint not null references public.symbols(id) on delete cascade,
  to_symbol_id   bigint not null references public.symbols(id) on delete cascade,
  kind           text not null check (kind in ('import', 'call')),
  confidence     text not null check (confidence in ('high', 'low')),
  line           integer check (line >= 1)
);

create index symbol_edges_owner_idx on public.symbol_edges (owner_id);
create index symbol_edges_from_idx on public.symbol_edges (from_symbol_id);
create index symbol_edges_to_idx on public.symbol_edges (to_symbol_id);
create index symbol_edges_snapshot_idx on public.symbol_edges (snapshot_id);

alter table public.symbol_edges enable row level security;

create policy "symbol_edges_select_own" on public.symbol_edges for select
  to authenticated using ((select auth.uid()) = owner_id);

grant select on public.symbol_edges to authenticated;

-- Jobs: background work run by the worker --------------------------------------

create table public.jobs (
  id          uuid primary key default gen_random_uuid(),
  owner_id    text not null default auth.uid() references auth."user"(id) on delete cascade,
  type        text not null
              check (type in ('import_repo', 'transcribe_scene', 'run_agent', 'check_changes')),
  status      text not null default 'queued'
              check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  progress    integer not null default 0 check (progress between 0 and 100),
  message     text,
  error       text,
  input       jsonb not null default '{}'::jsonb,
  result      jsonb,
  created_at  timestamptz not null default now(),
  started_at  timestamptz,
  finished_at timestamptz,
  check (pg_column_size(input) <= 16384)
);

create index jobs_owner_created_idx on public.jobs (owner_id, created_at desc);

alter table public.jobs enable row level security;

create policy "jobs_select_own" on public.jobs for select
  to authenticated using ((select auth.uid()) = owner_id);
-- A new job always starts queued: status is not in the insert grant, so its default applies.
create policy "jobs_insert_own" on public.jobs for insert
  to authenticated with check ((select auth.uid()) = owner_id);
-- The only change a creator can make is cancelling a job that has not finished.
create policy "jobs_cancel_own" on public.jobs for update
  to authenticated
  using ((select auth.uid()) = owner_id and status in ('queued', 'running'))
  with check ((select auth.uid()) = owner_id and status = 'cancelled');

grant select on public.jobs to authenticated;
grant insert (type, input) on public.jobs to authenticated;
grant update (status) on public.jobs to authenticated;
