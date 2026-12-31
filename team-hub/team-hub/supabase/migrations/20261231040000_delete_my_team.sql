-- Lets a team's owner or head coach delete their own team (for teams that break up).
-- Same cleanup as admin_delete_team: members go back to the join screen, and deleting the team row removes its data.
create or replace function public.delete_my_team(p_name text)
 returns text
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  tid bigint;
  tname text;
  allowed boolean;
begin
  select p.team_id into tid from public.profiles p where p.id = auth.uid();
  if tid is null then raise exception 'You''re not on a team.'; end if;
  select t.name,
         t.owner_id = auth.uid()
         or exists (select 1 from public.profiles p
                    where p.id = auth.uid() and p.team_id = tid
                      and (p.is_admin or (p.approved and p.is_coach and coalesce(p.staff_role, 'Head coach') in ('Head coach', 'Team owner'))))
    into tname, allowed
    from public.teams t where t.id = tid;
  if not coalesce(allowed, false) then raise exception 'Only the team owner or head coach can delete the team.'; end if;
  if p_name is null or btrim(p_name) <> tname then raise exception 'Team name didn''t match. Nothing was deleted.'; end if;
  update public.profiles set team_id = null, approved = false, is_coach = false, staff_role = null where team_id = tid and not is_admin;
  update public.profiles set team_id = null where team_id = tid and is_admin;
  delete from public.teams where id = tid;   -- deletes the team's data too
  return 'ok';
end $function$;

revoke execute on function public.delete_my_team(text) from public, anon;
grant execute on function public.delete_my_team(text) to authenticated;
