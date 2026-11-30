-- Remove the definer view; expose coach-only document links through an authenticated, team-scoped RPC.
drop view if exists public.staff_reviews;

create or replace function public.get_review_private_link(p_review_id bigint)
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  result text;
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Only team staff can access private review links.';
  end if;

  select r.link
    into result
    from public.reviews r
   where r.id = p_review_id
     and r.team_id = public.my_team();

  return result;
end
$function$;

revoke execute on function public.get_review_private_link(bigint) from public, anon;
grant execute on function public.get_review_private_link(bigint) to authenticated;
