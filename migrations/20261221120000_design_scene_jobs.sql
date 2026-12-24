-- designed scene jobs
--
-- A job type for designing one scene as code: a model lays the scene out again from its own words and figures, a checker measures the
-- drawing, and the result is returned on the job row for the browser to put on the scene (task 50). The job holds only the tour and the scene.
alter table public.jobs drop constraint jobs_type_check;
alter table public.jobs add constraint jobs_type_check check (type in ('import_repo', 'transcribe_scene', 'run_agent', 'check_changes', 'synthesize_scene', 'export_video', 'write_scene_code'));
