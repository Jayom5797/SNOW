-- Reactions to a shared video: anonymous totals only. Nobody who reacts is identified: a row is a video, a kind and a count.
-- Viewers have no table access. They call add_tour_reaction() and get_tour_reactions(), which answer only for an unlisted or public
-- tour with a published version, and only for the three kinds below. Anything else is ignored without an error. Callers are anonymous,
-- so a loop could inflate a total; it is capped, and a total should be read as a hint.
create table public.tour_reactions (
  tour_id uuid not null references public.tours(id) on delete cascade,
  kind    text not null check (kind in ('love', 'clever', 'relatable')),
  n       bigint not null default 0 check (n >= 0),
  primary key (tour_id, kind)
);
alter table public.tour_reactions enable row level security;
revoke all on public.tour_reactions from anon, authenticated;
grant select on public.tour_reactions to authenticated;
create policy tour_reactions_owner_select on public.tour_reactions
  for select to authenticated
  using (exists (select 1 from public.tours t where t.id = tour_id and t.owner_id = (select auth.uid())));

create function public.add_tour_reaction(p_slug text, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tour uuid;
begin
  if p_kind is null or p_kind not in ('love', 'clever', 'relatable') then
    return;
  end if;
  select t.id into v_tour
  from public.tours t
  where t.slug = p_slug
    and t.visibility in ('unlisted', 'public')
    and exists (select 1 from public.tour_versions v where v.tour_id = t.id);
  if v_tour is null then
    return;
  end if;
  insert into public.tour_reactions (tour_id, kind, n) values (v_tour, p_kind, 1)
  on conflict (tour_id, kind) do update set n = least(public.tour_reactions.n + 1, 1000000);
end;
$$;

create function public.get_tour_reactions(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(r.kind, r.n), '{}'::jsonb)
  from public.tour_reactions r
  join public.tours t on t.id = r.tour_id
  where t.slug = p_slug and t.visibility in ('unlisted', 'public');
$$;

revoke all on function public.add_tour_reaction(text, text) from public;
revoke all on function public.get_tour_reactions(text) from public;
grant execute on function public.add_tour_reaction(text, text) to anon, authenticated;
grant execute on function public.get_tour_reactions(text) to anon, authenticated;