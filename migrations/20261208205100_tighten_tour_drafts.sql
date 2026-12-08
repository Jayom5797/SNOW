-- tighten tour drafts
--
-- Two fixes found by backend/test/tours.local.js after the first tours migration:
--
-- 1. A CHECK passes when its expression is NULL, so content with no "scenes" key at all was
--    accepted. The scenes list is now required explicitly.
-- 2. Deleting a repository failed, because the database checked "a draft still points at this
--    snapshot" before it had removed the tour (and so the draft) in the same delete. The check
--    now runs at the end of the transaction. Deleting a repository still removes its tours and
--    drafts, while deleting a snapshot that a draft is pinned to, on its own, is still refused.

alter table public.tour_drafts drop constraint tour_drafts_content_check;
alter table public.tour_drafts add constraint tour_drafts_content_check check (
  jsonb_typeof(content) = 'object'
  and content ->> 'schema' = '1'
  and coalesce(jsonb_typeof(content -> 'scenes'), '') = 'array'
  and pg_column_size(content) <= 524288
);

alter table public.tour_drafts drop constraint tour_drafts_snapshot_id_fkey;
alter table public.tour_drafts add constraint tour_drafts_snapshot_id_fkey
  foreign key (snapshot_id) references public.snapshots(id) deferrable initially deferred;
