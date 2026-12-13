-- A made voice has a transcript too: the words and their times come from the speech service's own marks, not from listening.
-- The engine column says where a transcript came from, so it gains the value for Amazon Polly.
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.transcripts'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%engine%'
  loop
    execute format('alter table public.transcripts drop constraint %I', c.conname);
  end loop;
end
$$;
alter table public.transcripts add constraint transcripts_engine_check check (engine in ('transcribe', 'local-test', 'polly-neural'));