alter table public.reviews
  add column if not exists our_score integer,
  add column if not exists opponent_score integer,
  add column if not exists match_result text,
  add column if not exists match_duration_seconds integer;

grant select (our_score, opponent_score, match_result, match_duration_seconds)
  on public.reviews to authenticated;

drop view if exists public.player_reviews;
create view public.player_reviews with (security_invoker = true) as
select id, created_at, date, title, opponent, type, map, vod, starts_at, pov,
       whose, summary, body, team_id, published,
       our_score, opponent_score, match_result, match_duration_seconds
from public.reviews where published = true;
grant select on public.player_reviews to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team-vods','team-vods',false,2147483648,
  array['video/mp4','video/quicktime','video/webm','video/x-matroska','video/x-msvideo','video/mpeg','video/ogg'])
on conflict (id) do update set public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "Team staff upload private VODs" on storage.objects;
create policy "Team staff upload private VODs" on storage.objects for insert to authenticated
with check (bucket_id='team-vods' and (storage.foldername(name))[1]=public.my_team()::text and public.is_staff());
drop policy if exists "Team staff view private VOD objects" on storage.objects;
create policy "Team staff view private VOD objects" on storage.objects for select to authenticated
using (bucket_id='team-vods' and (storage.foldername(name))[1]=public.my_team()::text and public.is_staff());
drop policy if exists "Team staff delete private VOD objects" on storage.objects;
create policy "Team staff delete private VOD objects" on storage.objects for delete to authenticated
using (bucket_id='team-vods' and (storage.foldername(name))[1]=public.my_team()::text and public.is_staff());
