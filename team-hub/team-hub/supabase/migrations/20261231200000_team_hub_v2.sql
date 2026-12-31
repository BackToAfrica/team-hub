-- Team Hub v2: page-view counts, scrim RSVPs + post-scrim check, replies on VOD notes,
-- focus points that track a Riot stat, agent pool, agent fundamentals checklist.

-- 1. Page views (for the owner's Health page)
create table if not exists public.page_views (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  team_id bigint default public.my_team() references public.teams(id) on delete set null,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  route text not null check (char_length(route) between 1 and 40)
);
create index if not exists page_views_created_idx on public.page_views (created_at desc);
alter table public.page_views enable row level security;
drop policy if exists page_views_insert on public.page_views;
create policy page_views_insert on public.page_views for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists page_views_admin_read on public.page_views;
create policy page_views_admin_read on public.page_views for select to authenticated
  using ((select public.is_admin()));
grant select, insert on public.page_views to authenticated;

create or replace function public.admin_page_views(p_days integer default 30)
 returns table(route text, views bigint, people bigint, players bigint)
 language plpgsql stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if not public.is_admin() then raise exception 'Only the app owner can see this.'; end if;
  return query
    select v.route, count(*)::bigint, count(distinct v.user_id)::bigint,
           count(distinct v.user_id) filter (where not coalesce(p.is_coach, false) and p.staff_role is null)::bigint
      from public.page_views v left join public.profiles p on p.id = v.user_id
     where v.created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
     group by v.route order by 2 desc;
end $function$;
revoke execute on function public.admin_page_views(integer) from public, anon;
grant execute on function public.admin_page_views(integer) to authenticated;

-- 2. Scrim RSVPs (Playing / Maybe / Can't) and the post-scrim check
create table if not exists public.scrim_rsvp (
  scrim_id bigint not null references public.scrims(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  team_id bigint not null default public.my_team() references public.teams(id) on delete cascade,
  status text not null check (status in ('in', 'maybe', 'out')),
  note text check (note is null or char_length(note) <= 140),
  updated_at timestamptz not null default now(),
  primary key (scrim_id, user_id)
);
alter table public.scrim_rsvp enable row level security;
drop policy if exists scrim_rsvp_select on public.scrim_rsvp;
create policy scrim_rsvp_select on public.scrim_rsvp for select to authenticated
  using (team_id = (select public.my_team()) and (select public.is_member()));
drop policy if exists scrim_rsvp_insert on public.scrim_rsvp;
create policy scrim_rsvp_insert on public.scrim_rsvp for insert to authenticated
  with check (team_id = (select public.my_team()) and user_id = (select auth.uid()) and (select public.is_member())
              and exists (select 1 from public.scrims s where s.id = scrim_id and s.team_id = scrim_rsvp.team_id));
drop policy if exists scrim_rsvp_update on public.scrim_rsvp;
create policy scrim_rsvp_update on public.scrim_rsvp for update to authenticated
  using (team_id = (select public.my_team()) and user_id = (select auth.uid()))
  with check (team_id = (select public.my_team()) and user_id = (select auth.uid()));
drop policy if exists scrim_rsvp_delete on public.scrim_rsvp;
create policy scrim_rsvp_delete on public.scrim_rsvp for delete to authenticated
  using (team_id = (select public.my_team()) and user_id = (select auth.uid()));
grant select, insert, update, delete on public.scrim_rsvp to authenticated;

create table if not exists public.scrim_feedback (
  scrim_id bigint not null references public.scrims(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  team_id bigint not null default public.my_team() references public.teams(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  good text check (good is null or char_length(good) <= 300),
  fix text check (fix is null or char_length(fix) <= 300),
  created_at timestamptz not null default now(),
  primary key (scrim_id, user_id)
);
alter table public.scrim_feedback enable row level security;
drop policy if exists scrim_feedback_select on public.scrim_feedback;
create policy scrim_feedback_select on public.scrim_feedback for select to authenticated
  using (team_id = (select public.my_team()) and (user_id = (select auth.uid()) or (select public.is_staff())));
drop policy if exists scrim_feedback_insert on public.scrim_feedback;
create policy scrim_feedback_insert on public.scrim_feedback for insert to authenticated
  with check (team_id = (select public.my_team()) and user_id = (select auth.uid()) and (select public.is_member())
              and exists (select 1 from public.scrims s where s.id = scrim_id and s.team_id = scrim_feedback.team_id));
drop policy if exists scrim_feedback_update on public.scrim_feedback;
create policy scrim_feedback_update on public.scrim_feedback for update to authenticated
  using (team_id = (select public.my_team()) and user_id = (select auth.uid()))
  with check (team_id = (select public.my_team()) and user_id = (select auth.uid()));
grant select, insert, update on public.scrim_feedback to authenticated;

-- 3. Replies on VOD notes (a coach answers a player's note; the player sees the reply)
alter table public.vod_notes add column if not exists reply_to bigint references public.vod_notes(id) on delete cascade;
create index if not exists vod_notes_reply_idx on public.vod_notes (reply_to);
-- looked up without RLS so the policies below don't recurse into vod_notes
create or replace function public.vod_note_parent(p_id bigint)
 returns table(user_id uuid, review_id bigint)
 language sql stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$ select n.user_id, n.review_id from public.vod_notes n where n.id = p_id and n.team_id = public.my_team() $function$;
revoke execute on function public.vod_note_parent(bigint) from public, anon;
grant execute on function public.vod_note_parent(bigint) to authenticated;
drop policy if exists vod_notes_select on public.vod_notes;
create policy vod_notes_select on public.vod_notes for select to authenticated
  using (team_id = (select public.my_team()) and (
    user_id = (select auth.uid()) or (select public.is_staff())
    or (reply_to is not null and (select x.user_id from public.vod_note_parent(reply_to) x) = (select auth.uid()))));
drop policy if exists vod_notes_insert on public.vod_notes;
create policy vod_notes_insert on public.vod_notes for insert to authenticated
  with check (team_id = (select public.my_team()) and user_id = (select auth.uid()) and (select public.is_member())
              and exists (select 1 from public.reviews r where r.id = review_id and r.team_id = vod_notes.team_id)
              and (reply_to is null or (select x.review_id from public.vod_note_parent(reply_to) x) = review_id));

-- 4. Focus points that track a Riot stat (one stat per Work on item per player)
create table if not exists public.focus_metrics (
  work_on_id bigint not null references public.work_on(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  team_id bigint not null default public.my_team() references public.teams(id) on delete cascade,
  metric text not null check (metric in ('fd', 'fk', 'dpr', 'trades', 'hs', 'adr', 'kd')),
  created_at timestamptz not null default now(),
  primary key (work_on_id, user_id)
);
alter table public.focus_metrics enable row level security;
drop policy if exists focus_metrics_select on public.focus_metrics;
create policy focus_metrics_select on public.focus_metrics for select to authenticated
  using (team_id = (select public.my_team()) and (user_id = (select auth.uid()) or (select public.is_staff())));
drop policy if exists focus_metrics_write on public.focus_metrics;
create policy focus_metrics_write on public.focus_metrics for all to authenticated
  using (team_id = (select public.my_team()) and user_id = (select auth.uid()))
  with check (team_id = (select public.my_team()) and user_id = (select auth.uid()) and (select public.is_member())
              and exists (select 1 from public.work_on w where w.id = work_on_id and w.team_id = focus_metrics.team_id));
grant select, insert, update, delete on public.focus_metrics to authenticated;

-- 5. Agent pool: each player marks agents as main / playable / learning; the team sees the grid
create table if not exists public.agent_pool (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  agent text not null check (char_length(agent) between 1 and 30),
  team_id bigint not null default public.my_team() references public.teams(id) on delete cascade,
  level text not null check (level in ('main', 'playable', 'learning')),
  updated_at timestamptz not null default now(),
  primary key (user_id, agent)
);
alter table public.agent_pool enable row level security;
drop policy if exists agent_pool_select on public.agent_pool;
create policy agent_pool_select on public.agent_pool for select to authenticated
  using (team_id = (select public.my_team()) and (select public.is_member()));
drop policy if exists agent_pool_write on public.agent_pool;
create policy agent_pool_write on public.agent_pool for all to authenticated
  using (team_id = (select public.my_team()) and user_id = (select auth.uid()))
  with check (team_id = (select public.my_team()) and user_id = (select auth.uid()) and (select public.is_member()));
grant select, insert, update, delete on public.agent_pool to authenticated;

notify pgrst, 'reload schema';
