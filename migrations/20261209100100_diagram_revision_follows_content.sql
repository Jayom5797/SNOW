-- diagram revision follows the content
--
-- The revision exists so two tabs cannot overwrite each other's content. A rename must not move
-- it: a rename that raced a content save would make the save look like a conflict. Only a change
-- to the content bumps the revision. updated_at still moves on any change.
create or replace function public.diagrams_before_update() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.content is distinct from old.content then
    new.revision := old.revision + 1;
  else
    new.revision := old.revision;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
