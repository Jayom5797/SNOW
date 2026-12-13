-- create stuck counts
--
-- Anonymous totals of where people leave the start tour, finish it, or are offered a hint because they seemed stuck.
-- Nobody is identified: a row is a day, a kind, a name from a fixed list and a count. There is no user id, no address,
-- no tour id and no pointer position, so a row cannot be traced to a person (the mood reading licence allows totals
-- that identify no one, and nothing else).
--
-- Nobody reads or writes this table through the Data API. Visitors call count_stuck(), which accepts only the names in
-- the lists below and adds one to the day's count. Because callers are anonymous, nothing can stop someone from calling
-- it in a loop; the count is capped per row so a loop cannot grow the table, and the totals are a hint, not evidence.
create table public.stuck_counts (
  day  date not null default current_date,
  kind text not null check (kind in ('tour_leave', 'tour_finish', 'mood_hint')),
  key  text not null check (char_length(key) between 1 and 40),
  n    integer not null default 0 check (n >= 0),
  primary key (day, kind, key)
);
alter table public.stuck_counts enable row level security;
revoke all on public.stuck_counts from anon, authenticated;
-- Adding one -------------------------------------------------------------------------------------------------
-- p_kind 'tour_leave': the start tour was left at a stop (the stop's id).
-- p_kind 'tour_finish': the start tour was finished (key 'all').
-- p_kind 'mood_hint': a hint was offered because the reader saw confusion, frustration or being lost (the mood).
-- Anything else is ignored without an error, so a page that is newer or older than this list never breaks.
create function public.count_stuck(p_kind text, p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ok boolean;
begin
  v_ok := case p_kind
    when 'tour_leave' then p_key in ('next-step', 'make-link', 'brief', 'scenes', 'stage', 'voice', 'chat', 'timeline', 'publish')
    when 'tour_finish' then p_key = 'all'
    when 'mood_hint' then p_key in ('confused', 'frustrated', 'lost')
    else false
  end;
  if not coalesce(v_ok, false) then
    return;
  end if;
  insert into public.stuck_counts (day, kind, key, n)
  values (current_date, p_kind, p_key, 1)
  on conflict (day, kind, key) do update set n = least(public.stuck_counts.n + 1, 1000000);
end;
$$;
revoke all on function public.count_stuck(text, text) from public;
grant execute on function public.count_stuck(text, text) to anon, authenticated;
