-- Any approved team member can upload their own VODs, watch them, and keep timestamped notes.
-- A player's upload is private to them and their team's staff until a coach shares it with the team.

-- 1. Who uploaded a VOD
alter table public.reviews
  add column if not exists owner_id uuid default auth.uid() references public.profiles(id) on delete set null;
create index if not exists reviews_owner_idx on public.reviews (owner_id);
grant select (owner_id) on public.reviews to authenticated;

drop policy if exists reviews_owner_read on public.reviews;
create policy reviews_owner_read on public.reviews for select to authenticated
  using (team_id = (select public.my_team()) and owner_id = (select auth.uid()) and (select public.is_member()));

-- Players see shared VODs plus their own uploads (still without the coach-only link column)
drop view if exists public.player_reviews;
create view public.player_reviews with (security_invoker = true) as
select id, created_at, date, title, opponent, type, map, vod, starts_at, pov,
       whose, summary, body, team_id, published,
       our_score, opponent_score, match_result, match_duration_seconds,
       score, team_a_name, team_b_name, team_a_score, team_b_score, owner_id
from public.reviews where published = true or owner_id = auth.uid();
grant select on public.player_reviews to authenticated;

-- 2. Storage: members upload, view and delete files in their own folder: team-vods/<team id>/<user id>/...
drop policy if exists "Members upload own VODs" on storage.objects;
create policy "Members upload own VODs" on storage.objects for insert to authenticated
with check (bucket_id = 'team-vods' and (storage.foldername(name))[1] = public.my_team()::text
            and (storage.foldername(name))[2] = auth.uid()::text and public.is_member());
drop policy if exists "Members view own VOD objects" on storage.objects;
create policy "Members view own VOD objects" on storage.objects for select to authenticated
using (bucket_id = 'team-vods' and (storage.foldername(name))[1] = public.my_team()::text
       and (storage.foldername(name))[2] = auth.uid()::text and public.is_member());
drop policy if exists "Members delete own VOD objects" on storage.objects;
create policy "Members delete own VOD objects" on storage.objects for delete to authenticated
using (bucket_id = 'team-vods' and (storage.foldername(name))[1] = public.my_team()::text
       and (storage.foldername(name))[2] = auth.uid()::text and public.is_member());

-- 3. Create the review for an uploaded file (no AI needed)
create or replace function public.add_my_vod(p_path text, p_title text, p_type text, p_map text, p_date date, p_pov text, p_opponent text)
 returns bigint
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  tid bigint := public.my_team();
  rid bigint;
begin
  if auth.uid() is null or tid is null or not public.is_member() then raise exception 'Join a team before uploading VODs.'; end if;
  if p_path is null or p_path like '%..%' or p_path not like tid::text || '/' || auth.uid()::text || '/%' then
    raise exception 'Invalid upload location.';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'team-vods' and o.name = p_path) then
    raise exception 'The video upload didn''t finish. Try uploading it again.';
  end if;
  insert into public.reviews (team_id, owner_id, vod, title, type, map, date, pov, opponent, whose, published)
  values (tid, auth.uid(), 'storage://team-vods/' || p_path,
          coalesce(nullif(btrim(p_title), ''), 'My VOD'), nullif(btrim(p_type), ''), nullif(btrim(p_map), ''),
          p_date, nullif(btrim(p_pov), ''), nullif(btrim(p_opponent), ''), 'Our team', false)
  returning id into rid;
  return rid;
end $function$;

-- Delete your own upload; returns the storage path so the app can remove the file
create or replace function public.delete_my_vod(p_id bigint)
 returns text
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v text;
begin
  delete from public.reviews
   where id = p_id and owner_id = auth.uid() and team_id = public.my_team()
  returning vod into v;
  if not found then raise exception 'You can only delete VODs you uploaded.'; end if;
  return case when v like 'storage://team-vods/%' then substr(v, length('storage://team-vods/') + 1) else null end;
end $function$;

revoke execute on function public.add_my_vod(text, text, text, text, date, text, text) from public, anon;
grant execute on function public.add_my_vod(text, text, text, text, date, text, text) to authenticated;
revoke execute on function public.delete_my_vod(bigint) from public, anon;
grant execute on function public.delete_my_vod(bigint) to authenticated;

-- 4. Timestamped notes on any VOD a person can see. Private to the writer and team staff.
create table if not exists public.vod_notes (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  team_id bigint not null default public.my_team() references public.teams(id) on delete cascade,
  review_id bigint not null references public.reviews(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  t integer not null check (t >= 0),
  kind text not null default 'note' check (kind in ('good', 'bad', 'note')),
  note text not null check (char_length(note) between 1 and 1000)
);
create index if not exists vod_notes_review_idx on public.vod_notes (review_id, t);
create index if not exists vod_notes_user_idx on public.vod_notes (user_id);
alter table public.vod_notes enable row level security;

drop policy if exists vod_notes_select on public.vod_notes;
create policy vod_notes_select on public.vod_notes for select to authenticated
  using (team_id = (select public.my_team()) and (user_id = (select auth.uid()) or (select public.is_staff())));
drop policy if exists vod_notes_insert on public.vod_notes;
create policy vod_notes_insert on public.vod_notes for insert to authenticated
  with check (team_id = (select public.my_team()) and user_id = (select auth.uid()) and (select public.is_member())
              and exists (select 1 from public.reviews r where r.id = review_id and r.team_id = vod_notes.team_id));
drop policy if exists vod_notes_update on public.vod_notes;
create policy vod_notes_update on public.vod_notes for update to authenticated
  using (team_id = (select public.my_team()) and user_id = (select auth.uid()))
  with check (team_id = (select public.my_team()) and user_id = (select auth.uid()));
drop policy if exists vod_notes_delete on public.vod_notes;
create policy vod_notes_delete on public.vod_notes for delete to authenticated
  using (team_id = (select public.my_team()) and user_id = (select auth.uid()));

grant select, insert, update, delete on public.vod_notes to authenticated;

notify pgrst, 'reload schema';
