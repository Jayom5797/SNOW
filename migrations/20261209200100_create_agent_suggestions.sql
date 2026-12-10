-- create agent suggestions
--
-- What an agent proposes. A suggestion is only a proposal: nothing in a tour or the diagram library
-- changes until the creator accepts it (task 17). The worker validates each proposal in code before
-- storing it (every node cites lines that exist, with a quote that is really there), so a stored
-- suggestion is already well formed. Owner can read, and can accept or reject (the status only).
create table public.agent_suggestions (
  id         uuid primary key default gen_random_uuid(),
  run_id     uuid not null references public.agent_runs(id) on delete cascade,
  owner_id   text not null references auth."user"(id) on delete cascade,
  target     text not null check (target in ('diagram', 'scene')),
  title      text not null check (length(btrim(title)) between 1 and 120),
  proposal   jsonb not null check (jsonb_typeof(proposal) = 'object' and pg_column_size(proposal) <= 65536),
  status     text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now()
);
create index agent_suggestions_owner_idx on public.agent_suggestions (owner_id, created_at desc);
create index agent_suggestions_run_idx on public.agent_suggestions (run_id);
alter table public.agent_suggestions enable row level security;
create policy "agent_suggestions_select_own" on public.agent_suggestions for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "agent_suggestions_update_own" on public.agent_suggestions for update
  to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
grant select on public.agent_suggestions to authenticated;
-- Only the decision can change; the proposal itself never does.
grant update (status) on public.agent_suggestions to authenticated;