-- diagram scenes
--
-- Which scenes use a diagram, so the diagram page can link to each of them ("Open in the studio") and the studio can link back.
-- diagram_usage() already gives the count; this gives the rows. It runs as the caller, so row level security shows only the
-- caller's own tours, and a diagram that belongs to someone else lists nothing. At most 50 rows.
create function public.diagram_scenes(p_diagram_id uuid)
returns table (tour_id uuid, tour_title text, scene_key text, scene_title text, scene_number integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.tour_id, t.title, s.value ->> 'key', s.value ->> 'title', s.ordinality::integer
  from public.tour_drafts d
  join public.tours t on t.id = d.tour_id
  cross join lateral jsonb_array_elements(d.content -> 'scenes') with ordinality as s(value, ordinality)
  where s.value ->> 'diagram_id' = p_diagram_id::text
  order by t.updated_at desc, s.ordinality
  limit 50;
$$;
revoke all on function public.diagram_scenes(uuid) from public;
grant execute on function public.diagram_scenes(uuid) to authenticated;
