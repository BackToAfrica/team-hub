-- Organization operations: invitations, multi-team assignments, and audit history.
-- Additive only. Apply after 20261130190000_organization_foundation.sql in a disposable
-- Supabase branch before enabling the corresponding UI. Never apply directly to production.

begin;

create unique index if not exists teams_id_organization_id_unique
  on public.teams (id, organization_id);

create table if not exists public.organization_team_memberships (
  id bigserial primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  team_id bigint not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'player'
    check (role in ('team_owner','head_coach','coach','analyst','player','guest')),
  status text not null default 'active'
    check (status in ('active','suspended')),
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_team_memberships_team_org_fk
    foreign key (team_id, organization_id)
    references public.teams(id, organization_id) on delete cascade,
  unique (team_id, user_id)
);

create index if not exists org_team_memberships_user_idx
  on public.organization_team_memberships (user_id, organization_id, status);
create index if not exists org_team_memberships_team_idx
  on public.organization_team_memberships (team_id, status);

insert into public.organization_team_memberships
  (organization_id, team_id, user_id, role, status, assigned_by)
select t.organization_id, t.id, p.id,
       case
         when t.owner_id = p.id then 'team_owner'
         when coalesce(p.is_coach, false) then 'head_coach'
         when p.staff_role ilike '%analyst%' then 'analyst'
         when p.staff_role is not null then 'coach'
         else 'player'
       end,
       case when p.approved then 'active' else 'suspended' end,
       t.owner_id
from public.profiles p
join public.teams t on t.id = p.team_id
where t.organization_id is not null
on conflict (team_id, user_id) do nothing;

create table if not exists public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (length(trim(email)) between 3 and 320),
  role text not null
    check (role in ('org_admin','general_manager','head_coach','coach','analyst','player','guest')),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  invited_by uuid not null references public.profiles(id) on delete restrict,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (accepted_at is null or revoked_at is null)
);

create index if not exists organization_invitations_org_pending_idx
  on public.organization_invitations (organization_id, created_at desc)
  where accepted_at is null and revoked_at is null;
create index if not exists organization_invitations_email_pending_idx
  on public.organization_invitations (lower(email), expires_at)
  where accepted_at is null and revoked_at is null;

create table if not exists public.organization_invitation_teams (
  invitation_id uuid not null references public.organization_invitations(id) on delete cascade,
  team_id bigint not null references public.teams(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (invitation_id, team_id)
);

create table if not exists public.organization_audit_events (
  id bigserial primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists organization_audit_events_org_time_idx
  on public.organization_audit_events (organization_id, created_at desc);
create index if not exists organization_audit_events_actor_idx
  on public.organization_audit_events (actor_user_id, created_at desc);

alter table public.organization_team_memberships enable row level security;
alter table public.organization_invitations enable row level security;
alter table public.organization_invitation_teams enable row level security;
alter table public.organization_audit_events enable row level security;

revoke all on public.organization_team_memberships from anon, authenticated;
grant select, insert, update, delete on public.organization_team_memberships to authenticated;

drop policy if exists org_team_memberships_read on public.organization_team_memberships;
create policy org_team_memberships_read on public.organization_team_memberships
  for select to authenticated using (public.is_organization_member(organization_id));
drop policy if exists org_team_memberships_manage on public.organization_team_memberships;
create policy org_team_memberships_manage on public.organization_team_memberships
  for all to authenticated
  using (public.has_organization_role(organization_id, array['owner','org_admin']))
  with check (public.has_organization_role(organization_id, array['owner','org_admin']));

revoke all on public.organization_invitations from anon, authenticated;
grant select, insert on public.organization_invitations to authenticated;
grant update (revoked_at) on public.organization_invitations to authenticated;

drop policy if exists org_invitations_read on public.organization_invitations;
create policy org_invitations_read on public.organization_invitations
  for select to authenticated
  using (
    public.has_organization_role(organization_id, array['owner','org_admin'])
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
drop policy if exists org_invitations_create on public.organization_invitations;
create policy org_invitations_create on public.organization_invitations
  for insert to authenticated
  with check (
    invited_by = (select auth.uid())
    and public.has_organization_role(organization_id, array['owner','org_admin'])
    and expires_at > now()
    and expires_at <= now() + interval '14 days'
  );
drop policy if exists org_invitations_revoke on public.organization_invitations;
create policy org_invitations_revoke on public.organization_invitations
  for update to authenticated
  using (public.has_organization_role(organization_id, array['owner','org_admin']))
  with check (
    public.has_organization_role(organization_id, array['owner','org_admin'])
    and (revoked_at is null or revoked_at <= now())
  );

revoke all on public.organization_invitation_teams from anon, authenticated;
grant select, insert, delete on public.organization_invitation_teams to authenticated;
drop policy if exists org_invitation_teams_read on public.organization_invitation_teams;
create policy org_invitation_teams_read on public.organization_invitation_teams
  for select to authenticated
  using (exists (
    select 1 from public.organization_invitations i
    where i.id = invitation_id
      and (public.has_organization_role(i.organization_id, array['owner','org_admin'])
        or lower(i.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
  ));
drop policy if exists org_invitation_teams_manage on public.organization_invitation_teams;
create policy org_invitation_teams_manage on public.organization_invitation_teams
  for all to authenticated
  using (exists (
    select 1 from public.organization_invitations i
    where i.id = invitation_id
      and public.has_organization_role(i.organization_id, array['owner','org_admin'])
  ))
  with check (exists (
    select 1 from public.organization_invitations i
    join public.teams t on t.id = team_id and t.organization_id = i.organization_id
    where i.id = invitation_id
      and public.has_organization_role(i.organization_id, array['owner','org_admin'])
  ));

revoke all on public.organization_audit_events from anon, authenticated;
grant select on public.organization_audit_events to authenticated;
drop policy if exists org_audit_read on public.organization_audit_events;
create policy org_audit_read on public.organization_audit_events
  for select to authenticated
  using (public.has_organization_role(organization_id, array['owner','org_admin']));


grant usage, select on sequence public.organization_team_memberships_id_seq to authenticated;

-- Mirror future legacy profile team changes into the organization assignment layer.
-- The legacy profiles.team_id remains the app's active-team source until the
-- wider team-context refactor is completed.
create or replace function private.sync_profile_organization_team_assignment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth, pg_temp
as $function$
declare
  org_id uuid;
  assignment_role text;
begin
  if tg_op = 'UPDATE' and old.team_id is distinct from new.team_id and old.team_id is not null then
    update public.organization_team_memberships
       set status = 'suspended', updated_at = now()
     where team_id = old.team_id and user_id = new.id and role <> 'team_owner';
  end if;

  if new.team_id is null then
    return new;
  end if;

  select t.organization_id,
         case
           when t.owner_id = new.id then 'team_owner'
           when coalesce(new.is_coach, false) then 'head_coach'
           when new.staff_role ilike '%analyst%' then 'analyst'
           when new.staff_role is not null then 'coach'
           else 'player'
         end
    into org_id, assignment_role
    from public.teams t
   where t.id = new.team_id;

  if org_id is not null then
    insert into public.organization_team_memberships
      (organization_id, team_id, user_id, role, status, assigned_by)
    values
      (org_id, new.team_id, new.id, assignment_role,
       case when new.approved then 'active' else 'suspended' end, null)
    on conflict (team_id, user_id) do update
      set role = case when organization_team_memberships.role = 'team_owner'
                      then 'team_owner' else excluded.role end,
          status = excluded.status,
          updated_at = now();
  end if;
  return new;
end
$function$;

revoke all on function private.sync_profile_organization_team_assignment() from public, anon, authenticated;
drop trigger if exists profiles_sync_organization_team_assignment on public.profiles;
create trigger profiles_sync_organization_team_assignment
after insert or update of team_id, approved, is_coach, staff_role
on public.profiles
for each row execute function private.sync_profile_organization_team_assignment();

-- Keep privileged audit writes in a non-exposed schema. The trigger function is
-- SECURITY DEFINER only so users cannot forge or edit audit events directly.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.capture_organization_audit_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth, pg_temp
as $function$
declare
  old_row jsonb;
  new_row jsonb;
  org_id uuid;
  entity_key text;
  operation text := lower(tg_op);
begin
  if tg_op <> 'INSERT' then old_row := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then new_row := to_jsonb(new); end if;

  if tg_table_name = 'organizations' then
    org_id := coalesce((new_row ->> 'id')::uuid, (old_row ->> 'id')::uuid);
  else
    org_id := coalesce((new_row ->> 'organization_id')::uuid, (old_row ->> 'organization_id')::uuid);
  end if;
  entity_key := coalesce(new_row ->> 'id', old_row ->> 'id',
                         new_row ->> 'user_id', old_row ->> 'user_id');

  if org_id is not null then
    insert into public.organization_audit_events
      (organization_id, actor_user_id, action, entity_type, entity_id, before_data, after_data)
    values
      (org_id, auth.uid(), operation, tg_table_name, entity_key,
       old_row, new_row);
  end if;
  return coalesce(new, old);
end
$function$;

revoke all on function private.capture_organization_audit_event() from public, anon, authenticated;

drop trigger if exists organizations_audit on public.organizations;
create trigger organizations_audit after update on public.organizations
  for each row execute function private.capture_organization_audit_event();
drop trigger if exists organization_members_audit on public.organization_members;
create trigger organization_members_audit after insert or update or delete on public.organization_members
  for each row execute function private.capture_organization_audit_event();
drop trigger if exists organization_team_memberships_audit on public.organization_team_memberships;
create trigger organization_team_memberships_audit after insert or update or delete on public.organization_team_memberships
  for each row execute function private.capture_organization_audit_event();
drop trigger if exists organization_invitations_audit on public.organization_invitations;
create trigger organization_invitations_audit after insert or update or delete on public.organization_invitations
  for each row execute function private.capture_organization_audit_event();

-- Atomic invite acceptance. The public RPC is SECURITY INVOKER; the internal
-- SECURITY DEFINER routine verifies the authenticated email, token digest,
-- expiry, and one-time state before writing any membership rows.
create or replace function private.accept_organization_invitation(p_token_hash text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth, pg_temp
as $function$
declare
  invite public.organization_invitations%rowtype;
  caller uuid := auth.uid();
  caller_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if caller is null or caller_email = '' then
    raise exception 'Sign in with the invited email address before accepting this invitation.';
  end if;
  if p_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invitation link is invalid or expired.';
  end if;

  update public.organization_invitations i
     set accepted_at = now()
   where i.token_hash = p_token_hash
     and lower(i.email) = caller_email
     and i.accepted_at is null
     and i.revoked_at is null
     and i.expires_at > now()
  returning i.* into invite;

  if not found then
    raise exception 'Invitation link is invalid, expired, revoked, or already used.';
  end if;

  insert into public.organization_members (organization_id, user_id, role, status, invited_by)
  values (invite.organization_id, caller, invite.role, 'active', invite.invited_by)
  on conflict (organization_id, user_id) do update
    set role = case when organization_members.role = 'owner' then 'owner' else excluded.role end,
        status = 'active',
        updated_at = now();

  insert into public.organization_team_memberships
    (organization_id, team_id, user_id, role, status, assigned_by)
  select invite.organization_id, it.team_id, caller,
         case
           when invite.role in ('org_admin','general_manager','head_coach') then 'head_coach'
           when 'coach' then 'coach'
           when 'analyst' then 'analyst'
           when 'guest' then 'guest'
           else 'player'
         end,
         'active', invite.invited_by
  from public.organization_invitation_teams it
  where it.invitation_id = invite.id
  on conflict (team_id, user_id) do update
    set status = 'active', updated_at = now();

  return invite.organization_id;
end
$function$;

revoke all on function private.accept_organization_invitation(text) from public, anon, authenticated;
grant execute on function private.accept_organization_invitation(text) to authenticated;

create or replace function public.accept_organization_invitation(p_token_hash text)
returns uuid
language sql
security invoker
set search_path = pg_catalog, public, private, pg_temp
as $function$
  select private.accept_organization_invitation(p_token_hash)
$function$;
revoke all on function public.accept_organization_invitation(text) from public, anon;
grant execute on function public.accept_organization_invitation(text) to authenticated;

commit;
