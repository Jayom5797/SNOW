-- create feedback pins
--
-- A viewer of a published tour (no account) can pin a short comment to a scene at a moment ("this is
-- confusing at 0:42"). The tour's owner sees the pins as markers on the player's timeline and in a list,
-- and can mark them resolved or delete them. Viewers cannot read pins, not even other viewers' pins, so
-- the table cannot be used to show text to anyone but the owner.
--
-- Viewers have no table access. They call add_feedback_pin(), which answers only for a tour that is
-- unlisted or public and has the version the viewer is watching, checks that the scene is in that version,
-- trims and limits the text, and limits how fast pins can arrive.
create table public.feedback_pins (
  id          uuid primary key default gen_random_uuid(),
  tour_id     uuid not null references public.tours(id) on delete cascade,
  owner_id    text not null references auth."user"(id) on delete cascade,
  version     integer not null check (version >= 1),
  scene_key   text not null check (char_length(scene_key) between 1 and 64),
  at_ms       integer not null check (at_ms between 0 and 3600000),
  body        text not null check (char_length(body) between 1 and 500),
  author_name text check (author_name is null or char_length(author_name) between 1 and 60),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);
create index feedback_pins_tour_idx on public.feedback_pins (tour_id, created_at desc);
create index feedback_pins_owner_idx on public.feedback_pins (owner_id, resolved_at);
alter table public.feedback_pins enable row level security;

-- The owner reads, resolves and deletes their pins. Nobody inserts through the Data API, and the only
-- column that can be changed is resolved_at.
create policy "feedback_pins_select_own" on public.feedback_pins for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "feedback_pins_update_own" on public.feedback_pins for update
  to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "feedback_pins_delete_own" on public.feedback_pins for delete
  to authenticated using ((select auth.uid()) = owner_id);
grant select, delete on public.feedback_pins to authenticated;
grant update (resolved_at) on public.feedback_pins to authenticated;

-- Adding a pin ------------------------------------------------------------------------------------------
-- Returns { id, created_at }. Every refusal is a plain error code the page turns into a sentence:
-- tour_not_found (private, unknown slug, or a version that does not exist), scene_not_found, bad_body,
-- bad_name, bad_time, too_many_pins (300 on one tour) and slow_down (12 in the last minute on one tour).
create function public.add_feedback_pin(p_slug text, p_version integer, p_scene_key text, p_at_ms integer, p_body text, p_name text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tour record;
  v_body text := btrim(coalesce(p_body, ''));
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_id uuid;
  v_created timestamptz;
begin
  select t.id as tour_id, v.owner_id, v.version, v.content into v_tour
  from public.tours t
  join public.tour_versions v on v.tour_id = t.id
  where t.slug = p_slug and t.visibility in ('unlisted', 'public') and v.version = p_version;
  if not found then
    raise exception 'tour_not_found' using errcode = 'P0001';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_tour.content -> 'tour' -> 'scenes') as s where s ->> 'key' = p_scene_key) then
    raise exception 'scene_not_found' using errcode = 'P0001';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 500 then
    raise exception 'bad_body' using errcode = 'P0001', hint = 'Write between 1 and 500 characters.';
  end if;
  if v_name is not null and char_length(v_name) > 60 then
    raise exception 'bad_name' using errcode = 'P0001', hint = 'A name can have at most 60 characters.';
  end if;
  if p_at_ms is null or p_at_ms < 0 or p_at_ms > 3600000 then
    raise exception 'bad_time' using errcode = 'P0001';
  end if;
  if (select count(*) from public.feedback_pins where tour_id = v_tour.tour_id) >= 300 then
    raise exception 'too_many_pins' using errcode = 'P0001', hint = 'This tour has all the feedback it can hold.';
  end if;
  if (select count(*) from public.feedback_pins where tour_id = v_tour.tour_id and created_at > now() - interval '1 minute') >= 12 then
    raise exception 'slow_down' using errcode = 'P0001', hint = 'Too many pins just now. Try again in a minute.';
  end if;
  insert into public.feedback_pins (tour_id, owner_id, version, scene_key, at_ms, body, author_name)
  values (v_tour.tour_id, v_tour.owner_id, v_tour.version, p_scene_key, p_at_ms, v_body, v_name)
  returning id, created_at into v_id, v_created;
  return jsonb_build_object('id', v_id, 'created_at', v_created);
end;
$$;
revoke all on function public.add_feedback_pin(text, integer, text, integer, text, text) from public;
grant execute on function public.add_feedback_pin(text, integer, text, integer, text, text) to anon, authenticated;
