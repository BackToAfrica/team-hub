-- A team owner or coach can also be a player: staff link a roster slot to any account on the team,
-- and roster slots claimed by staff stay on the public roster.
create or replace function public.link_roster_slot(p_rid bigint, p_user uuid)
 returns text
 language plpgsql security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare r public.roster; u public.profiles;
begin
  if not public.is_staff() then raise exception 'Only team staff can link accounts to roster slots.'; end if;
  select * into r from public.roster where id = p_rid and team_id = public.my_team();
  if r.id is null then raise exception 'Roster slot not found.'; end if;
  if r.claimed_by is not null then raise exception 'That slot is already linked to an account.'; end if;
  select * into u from public.profiles where id = p_user and team_id = public.my_team();
  if u.id is null then raise exception 'That account isn''t on your team.'; end if;
  if exists (select 1 from public.roster where claimed_by = p_user) then raise exception 'That account is already linked to another roster slot.'; end if;
  update public.roster set claimed_by = p_user, claim_status = 'approved' where id = p_rid;
  -- keep is_coach / staff_role as they are: they're staff and a player
  update public.profiles
     set ign = coalesce(nullif(r.ign, ''), ign), role = coalesce(r.role, role), is_igl = coalesce(r.is_igl, is_igl),
         is_trial = coalesce(r.is_trial, is_trial), approved = true
   where id = p_user;
  return 'linked';
end $function$;
revoke execute on function public.link_roster_slot(bigint, uuid) from public, anon;
grant execute on function public.link_roster_slot(bigint, uuid) to authenticated;

create or replace function public.team_public_roster(tid bigint)
 returns table(name text, ign text, role text, is_igl boolean, is_trial boolean, status text)
 language plpgsql stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if not public.is_staff() then raise exception 'Coaches only.'; end if;
  return query
  select coalesce(nullif(r.ign, ''), r.name), r.ign, r.role, r.is_igl, r.is_trial, coalesce(r.status, 'Active')
    from public.roster r
   where r.team_id = tid and coalesce(r.status, 'Active') <> 'Coach'
   order by coalesce(r.status, 'Active'), r.name;
end $function$;

notify pgrst, 'reload schema';
