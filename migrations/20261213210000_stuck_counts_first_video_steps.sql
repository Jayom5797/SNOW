-- count stuck: the stops of the first-video guide
--
-- The start tour became a guided first video, so its stops have new names. The list of names count_stuck accepts is replaced
-- (the old names stay, so counts already stored keep their meaning and an older page still works). Everything else about the
-- table and the function is as in 20261213200000.
create or replace function public.count_stuck(p_kind text, p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ok boolean;
begin
  v_ok := case p_kind
    when 'tour_leave' then p_key in ('next-step', 'make-link', 'brief', 'scenes', 'stage', 'voice', 'chat', 'timeline', 'publish', 'import', 'plan', 'ready', 'edit', 'share')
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