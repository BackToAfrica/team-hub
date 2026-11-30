-- Keep coach-only review links out of the player-facing Data API.
-- Players can read only safe columns through player_reviews; staff use staff_reviews.
create or replace view public.staff_reviews
with (security_barrier = true)
as
select *
from public.reviews
where team_id = (select public.my_team())
  and (select public.is_staff());

revoke select on table public.reviews from public, anon, authenticated;
grant select (
  id, created_at, date, title, opponent, type, map, vod,
  summary, body, team_id, starts_at, pov, whose, published
) on table public.reviews to authenticated;

grant select on public.player_reviews, public.staff_reviews to authenticated;
