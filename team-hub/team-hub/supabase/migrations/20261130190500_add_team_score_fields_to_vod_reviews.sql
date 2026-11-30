alter table public.reviews
  add column if not exists score text,
  add column if not exists team_a_name text,
  add column if not exists team_b_name text;
grant select (score, team_a_name, team_b_name) on public.reviews to authenticated;
drop view if exists public.player_reviews;
create view public.player_reviews with (security_invoker = true) as
select id, created_at, date, title, opponent, type, map, vod, starts_at, pov,
       whose, summary, body, team_id, published,
       our_score, opponent_score, match_result, match_duration_seconds,
       score, team_a_name, team_b_name
from public.reviews where published = true;
grant select on public.player_reviews to authenticated;
