-- clean up can ask if published
--
-- The daily clean-up (worker/src/cleanup.js) deletes stored files that have no recording row. Before it deletes one it asks whether a
-- published version of a tour still uses it (a published video keeps playing after the draft dropped the recording). The worker runs as
-- service_role, which could not call this function, and an error there means "keep the file": nothing would ever be cleaned up.
grant execute on function public.recording_is_published(uuid) to service_role;
