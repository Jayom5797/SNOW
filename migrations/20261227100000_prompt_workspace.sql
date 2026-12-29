-- prompt workspace
--
-- A film made from a written idea has no GitHub repository, but a tour belongs to a repository and its newest finished import (its snapshot).
-- Every creator can have one workspace repository, snow/prompt-videos, with one finished import that holds no files. A tour made from a prompt
-- lives there. The app hides this repository from the lists of imports; nothing else about it is special.
--
-- Safe to call again: it returns the existing repository. It runs as the owner of the function because creators may not insert snapshots
-- (only the worker does), and it only ever creates rows for the caller.
create function public.ensure_prompt_workspace() returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user text := (select auth.uid());
  v_repository uuid;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select r.id into v_repository from public.repositories r where r.owner_id = v_user and r.github_owner = 'snow' and r.github_name = 'prompt-videos';
  if v_repository is null then
    insert into public.repositories (owner_id, github_owner, github_name) values (v_user, 'snow', 'prompt-videos') returning id into v_repository;
  end if;
  if not exists (select 1 from public.snapshots s where s.repository_id = v_repository and s.status = 'ready') then
    insert into public.snapshots (repository_id, owner_id, commit_sha, status, file_count, total_bytes, completed_at)
    values (v_repository, v_user, repeat('0', 40), 'ready', 0, 0, now())
    on conflict (repository_id, commit_sha) do update set status = 'ready', completed_at = coalesce(public.snapshots.completed_at, now());
  end if;
  return v_repository;
end;
$$;
revoke all on function public.ensure_prompt_workspace() from public;
grant execute on function public.ensure_prompt_workspace() to authenticated;
