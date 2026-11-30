-- Let coaches explicitly publish VOD reviews to their own roster.
-- Player access is read-only and limited to a safe projection that excludes coach-only document links.
alter table public.reviews
  add column if not exists published boolean not null default false;

drop policy if exists reviews_player_read on public.reviews;
create policy reviews_player_read
  on public.reviews
  for select
  to authenticated
  using (
    team_id = (select public.my_team())
    and (select public.is_member())
    and published
    and (select public.can_see('reviews'))
  );

create or replace view public.player_reviews
with (security_invoker = true)
as
select
  id, created_at, date, title, opponent, type, map, vod,
  starts_at, pov, whose, summary, body, team_id, published
from public.reviews;

grant select on public.player_reviews to authenticated;
