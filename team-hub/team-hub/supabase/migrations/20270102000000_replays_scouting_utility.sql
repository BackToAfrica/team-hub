-- Match replays, round 2:
--  * scrims and Premier games are saved as replays automatically by riot-sync (source 'auto')
--  * opponents: tag who a replay was against; scouting saves opponents' own games (kind 'scout', their_team = their side)
--  * utility markers: players mark smokes, flashes, mollies and walls by hand, because Riot's match data has none
alter table public.replays add column if not exists opponent text check (opponent is null or char_length(opponent) <= 80);
alter table public.replays add column if not exists kind text not null default 'team' check (kind in ('team', 'scout'));
alter table public.replays add column if not exists their_team text;
alter table public.replays add column if not exists source text not null default 'upload' check (source in ('upload', 'auto', 'scout'));
create index if not exists replays_team_opp_idx on public.replays (team_id, opponent);
grant update (title, our_team, opponent, their_team) on public.replays to authenticated;

create table if not exists public.replay_utils (
  id bigint generated always as identity primary key,
  replay_id bigint not null references public.replays(id) on delete cascade,
  team_id bigint not null default public.my_team() references public.teams(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  round integer not null check (round between 0 and 60),
  ms integer not null check (ms between 0 and 600000),
  kind text not null check (kind in ('smoke', 'flash', 'molly', 'wall', 'other')),
  dur integer not null default 15000 check (dur between 500 and 60000),
  x real not null, y real not null, x2 real, y2 real,
  side text check (side is null or char_length(side) <= 20),
  label text check (label is null or char_length(label) <= 40),
  created_at timestamptz not null default now()
);
create index if not exists replay_utils_replay_idx on public.replay_utils (replay_id, round, ms);
alter table public.replay_utils enable row level security;
drop policy if exists replay_utils_select on public.replay_utils;
create policy replay_utils_select on public.replay_utils for select to authenticated
  using (team_id = (select public.my_team()) and (select public.is_member()));
drop policy if exists replay_utils_insert on public.replay_utils;
create policy replay_utils_insert on public.replay_utils for insert to authenticated
  with check (team_id = (select public.my_team()) and user_id = (select auth.uid()) and (select public.is_member())
              and exists (select 1 from public.replays r where r.id = replay_id and r.team_id = replay_utils.team_id));
drop policy if exists replay_utils_delete on public.replay_utils;
create policy replay_utils_delete on public.replay_utils for delete to authenticated
  using (team_id = (select public.my_team()) and (user_id = (select auth.uid()) or (select public.is_staff())));
grant select, insert, delete on public.replay_utils to authenticated;
