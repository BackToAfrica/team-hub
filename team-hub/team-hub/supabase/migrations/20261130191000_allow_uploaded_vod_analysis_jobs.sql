alter table public.vod_analysis_jobs drop constraint if exists vod_analysis_jobs_source_check;
alter table public.vod_analysis_jobs add constraint vod_analysis_jobs_source_check
check (source = any (array['youtube'::text, 'upload'::text]));
