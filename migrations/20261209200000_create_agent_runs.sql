-- create agent runs and their steps
--
-- An agent run is one pass of a bounded AI helper (first the Tour Builder) over one imported
-- repository, started by a job. Every model call and every tool call is recorded as a step, so a
-- creator (and we) can see what the agent read and why it stopped. The worker writes these rows as
-- service_role, so there are no write grants. The owner can read their own runs and steps.
create table public.agent_runs (
  id            uuid primary key default gen_random_uuid(),
  owner_id      text not null references auth."user"(id) on delete cascade,
  job_id        uuid not null unique references public.jobs(id) on delete cascade,
  agent         text not null check (agent in ('tour_builder', 'maintenance', 'improvement')),
  repository_id uuid not null references public.repositories(id) on delete cascade,
  snapshot_id   uuid not null references public.snapshots(id) deferrable initially deferred,
  goal          text not null check (length(btrim(goal)) between 1 and 1000),
  model         text not null,
  status        text not null default 'running' check (status in ('running', 'succeeded', 'stopped', 'failed', 'cancelled')),
  -- Why it ended: finished, step_limit, token_limit, time_limit, cancelled, error.
  stop_reason   text,
  limits        jsonb not null,
  step_count    integer not null default 0,
  input_tokens  integer not null default 0,
  output_tokens integer not null default 0,
  cost_estimate numeric(10, 5) not null default 0,
  summary       text,
  error         text,
  created_at    timestamptz not null default now(),
  finished_at   timestamptz
);
create index agent_runs_owner_idx on public.agent_runs (owner_id, created_at desc);
create index agent_runs_repository_idx on public.agent_runs (repository_id);
alter table public.agent_runs enable row level security;
create policy "agent_runs_select_own" on public.agent_runs for select
  to authenticated using ((select auth.uid()) = owner_id);
grant select on public.agent_runs to authenticated;

create table public.agent_steps (
  id            bigint generated always as identity primary key,
  run_id        uuid not null references public.agent_runs(id) on delete cascade,
  owner_id      text not null references auth."user"(id) on delete cascade,
  step_no       integer not null check (step_no >= 1),
  kind          text not null check (kind in ('model', 'tool')),
  tool          text,
  -- Trimmed on purpose: this is an audit trail, not a copy of the repository.
  input         text check (length(input) <= 4000),
  output        text check (length(output) <= 4000),
  is_error      boolean not null default false,
  input_tokens  integer,
  output_tokens integer,
  latency_ms    integer,
  created_at    timestamptz not null default now()
);
create index agent_steps_run_idx on public.agent_steps (run_id, step_no);
create index agent_steps_owner_idx on public.agent_steps (owner_id);
alter table public.agent_steps enable row level security;
create policy "agent_steps_select_own" on public.agent_steps for select
  to authenticated using ((select auth.uid()) = owner_id);
grant select on public.agent_steps to authenticated;