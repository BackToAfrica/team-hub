-- Add a VOD by link (YouTube or Twitch) instead of uploading the file.
-- Works for any approved team member. Like an uploaded file, it's private to the person who added it
-- and the team's staff until a coach shares it with players.
create or replace function public.add_vod_link(p_url text, p_title text, p_type text, p_map text, p_date date, p_pov text, p_opponent text)
 returns bigint
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  tid bigint := public.my_team();
  rid bigint;
  u text := btrim(coalesce(p_url, ''));
begin
  if auth.uid() is null or tid is null or not public.is_member() then raise exception 'Join a team before adding VODs.'; end if;
  if char_length(u) > 500 or u !~* '^https://(www\.|m\.)?(youtube\.com/(watch\?|live/|shorts/|embed/)|youtu\.be/|twitch\.tv/videos/)' then
    raise exception 'Paste a YouTube or Twitch video link (for example https://www.youtube.com/watch?v=...).';
  end if;
  insert into public.reviews (team_id, owner_id, vod, title, type, map, date, pov, opponent, whose, published)
  values (tid, auth.uid(), u,
          left(coalesce(nullif(btrim(p_title), ''), 'VOD'), 120), nullif(btrim(p_type), ''), left(nullif(btrim(p_map), ''), 40),
          p_date, left(nullif(btrim(p_pov), ''), 40), left(nullif(btrim(p_opponent), ''), 80),
          case when p_type = 'Pro reference' then 'Other teams' else 'Our team' end, false)
  returning id into rid;
  return rid;
end $function$;
revoke all on function public.add_vod_link(text, text, text, text, date, text, text) from public, anon;
grant execute on function public.add_vod_link(text, text, text, text, date, text, text) to authenticated;
