-- export video jobs
--
-- A job type for turning a published video into an MP4 file in the cloud. The job row holds the tour, its link name and the version being
-- drawn; the exporter fills in progress while it draws, and on success puts the file's address and size in `result`.
alter table public.jobs drop constraint jobs_type_check;
alter table public.jobs add constraint jobs_type_check check (type in ('import_repo', 'transcribe_scene', 'run_agent', 'check_changes', 'synthesize_scene', 'export_video'));