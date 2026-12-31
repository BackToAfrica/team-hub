-- Match replays: a player drops a VALORANT replay (.vrf) in the app. The app reads the match ID from the file,
-- the riot-sync function pulls that match from Riot (via HenrikDev) and stores the round data here.
-- The replay file itself is never uploaded.
create table if not exists public.replays (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  match_id text not null check (match_id ~* '^[0-9a-f-]{20,64}$'),
  uploaded_by uuid references public.profiles(id) on delete set null,
  title text check (title is null or char_length(title) <= 80),
  map text,
  queue text,
  started_at timestamptz,
  score text,
  our_team text,
  data jsonb not null,
  created_at timestamptz not null default now(),
  unique (team_id, match_id)
);
create index if not exists replays_team_idx on public.replays (team_id, started_at desc);
alter table public.replays enable row level security;
drop policy if exists replays_select on public.replays;
create policy replays_select on public.replays for select to authenticated
  using (team_id = (select public.my_team()) and (select public.is_member()));
-- inserts and data refreshes happen in the riot-sync function (service role)
drop policy if exists replays_update on public.replays;
create policy replays_update on public.replays for update to authenticated
  using (team_id = (select public.my_team()) and (uploaded_by = (select auth.uid()) or (select public.is_staff())))
  with check (team_id = (select public.my_team()));
drop policy if exists replays_delete on public.replays;
create policy replays_delete on public.replays for delete to authenticated
  using (team_id = (select public.my_team()) and (uploaded_by = (select auth.uid()) or (select public.is_staff())));
grant select, delete on public.replays to authenticated;
grant update (title, our_team) on public.replays to authenticated;

-- Timestamped notes on a replay round
create table if not exists public.replay_notes (
  id bigint generated always as identity primary key,
  replay_id bigint not null references public.replays(id) on delete cascade,
  team_id bigint not null default public.my_team() references public.teams(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  round integer not null check (round between 0 and 60),
  ms integer not null default 0 check (ms between 0 and 600000),
  kind text not null default 'note' check (kind in ('good', 'bad', 'note')),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists replay_notes_replay_idx on public.replay_notes (replay_id, round, ms);
alter table public.replay_notes enable row level security;
drop policy if exists replay_notes_select on public.replay_notes;
create policy replay_notes_select on public.replay_notes for select to authenticated
  using (team_id = (select public.my_team()) and (select public.is_member()));
drop policy if exists replay_notes_insert on public.replay_notes;
create policy replay_notes_insert on public.replay_notes for insert to authenticated
  with check (team_id = (select public.my_team()) and user_id = (select auth.uid()) and (select public.is_member())
              and exists (select 1 from public.replays r where r.id = replay_id and r.team_id = replay_notes.team_id));
drop policy if exists replay_notes_delete on public.replay_notes;
create policy replay_notes_delete on public.replay_notes for delete to authenticated
  using (team_id = (select public.my_team()) and (user_id = (select auth.uid()) or (select public.is_staff())));
grant select, insert, delete on public.replay_notes to authenticated;
