-- create tour view counts
--
-- Anonymous totals for a published video: how often it was opened, started, finished, and where in the video people stopped.
-- Nobody who watches is identified. A row is a video, a day, a kind, a small key and a count. There is no viewer id, no address,
-- no session and no timestamp finer than a day, so a row cannot be traced to a person.
--
--   view     the page was opened                                   key 'all'
--   play     the video was started                                 key 'all'
--   finish   the video was watched to its end                      key 'all'
--   leave    the viewer left before the end, in this tenth of it   key '0' to '9'
--   seconds  seconds of the video that were actually watched       key 'all' (the sum, so the average is seconds / play)
--
-- Viewers have no account and no table access: they call count_tour_view(), which accepts only an unlisted or public tour with a
-- published version and only the kinds and keys above. Because callers are anonymous, nothing can stop someone from calling it in
-- a loop; a row is capped so a loop cannot grow the table, and a small number of plays should be read as a hint, not as evidence.
-- The owner of the tour reads the totals of their own tours (row level security), and nobody else reads anything.
create table public.tour_view_counts (
  tour_id uuid not null references public.tours(id) on delete cascade,
  day     date not null default current_date,
  kind    text not null check (kind in ('view', 'play', 'finish', 'leave', 'seconds')),
  key     text not null check (key in ('all', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9')),
  n       bigint not null default 0 check (n >= 0),
  primary key (tour_id, day, kind, key),
  check ((kind = 'leave') = (key <> 'all'))
);
alter table public.tour_view_counts enable row level security;
revoke all on public.tour_view_counts from anon, authenticated;
grant select on public.tour_view_counts to authenticated;
create policy tour_view_counts_owner_select on public.tour_view_counts
  for select to authenticated
  using (exists (select 1 from public.tours t where t.id = tour_id and t.owner_id = (select auth.uid())));
-- Adding to a count ------------------------------------------------------------------------------------------
-- Anything that does not fit (an unknown slug, a private tour, an unknown kind or key, a count out of range) is ignored without
-- an error, so a page that is newer or older than this function never breaks and a probe learns nothing about which links exist.
create function public.count_tour_view(p_slug text, p_kind text, p_key text default 'all', p_n integer default 1)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tour uuid;
  v_ok   boolean;
begin
  v_ok := case p_kind
    when 'view'    then p_key = 'all' and p_n = 1
    when 'play'    then p_key = 'all' and p_n = 1
    when 'finish'  then p_key = 'all' and p_n = 1
    when 'leave'   then p_key in ('0', '1', '2', '3', '4', '5', '6', '7', '8', '9') and p_n = 1
    when 'seconds' then p_key = 'all' and p_n between 1 and 7200
    else false
  end;
  if not coalesce(v_ok, false) then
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
  insert into public.tour_view_counts (tour_id, day, kind, key, n)
  values (v_tour, current_date, p_kind, p_key, p_n)
  on conflict (tour_id, day, kind, key) do update set n = least(public.tour_view_counts.n + excluded.n, 1000000000);
end;
$$;
revoke all on function public.count_tour_view(text, text, text, integer) from public;
grant execute on function public.count_tour_view(text, text, text, integer) to anon, authenticated;
