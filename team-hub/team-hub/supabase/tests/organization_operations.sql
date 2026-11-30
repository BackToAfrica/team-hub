-- Run after organization foundation + operations migrations in a disposable branch.
-- Read-only structural/security assertions; does not create users or mutate app data.
do $test$
begin
  if to_regclass('public.organization_team_memberships') is null
     or to_regclass('public.organization_invitations') is null
     or to_regclass('public.organization_invitation_teams') is null
     or to_regclass('public.organization_audit_events') is null then
    raise exception 'Organization operations tables are missing.';
  end if;

  if exists (
    select 1 from pg_class c
    where c.oid in (
      'public.organization_team_memberships'::regclass,
      'public.organization_invitations'::regclass,
      'public.organization_invitation_teams'::regclass,
      'public.organization_audit_events'::regclass
    ) and not c.relrowsecurity
  ) then
    raise exception 'RLS must be enabled on every organization operations table.';
  end if;

  if has_table_privilege('anon', 'public.organization_invitations', 'select')
     or has_table_privilege('anon', 'public.organization_invitations', 'insert')
     or has_table_privilege('anon', 'public.organization_audit_events', 'select') then
    raise exception 'Anonymous users must not access organization operations data.';
  end if;

  if has_table_privilege('authenticated', 'public.organization_audit_events', 'insert')
     or has_table_privilege('authenticated', 'public.organization_audit_events', 'update')
     or has_table_privilege('authenticated', 'public.organization_audit_events', 'delete') then
    raise exception 'Audit events must be append-only and trigger-managed.';
  end if;

  if has_function_privilege('anon', 'public.accept_organization_invitation(text)', 'execute') then
    raise exception 'Anonymous users must not accept organization invitations.';
  end if;

  if not has_function_privilege('authenticated', 'public.accept_organization_invitation(text)', 'execute') then
    raise exception 'Authenticated users need the invitation acceptance RPC.';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.organization_team_memberships'::regclass
      and tgname = 'organization_team_memberships_audit'
      and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.organization_invitations'::regclass
      and tgname = 'organization_invitations_audit'
      and not tgisinternal
  ) then
    raise exception 'Organization audit triggers are missing.';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.profiles'::regclass
      and tgname = 'profiles_sync_organization_team_assignment'
      and not tgisinternal
  ) then
    raise exception 'Legacy profile-to-team assignment synchronization trigger is missing.';
  end if;

  if not has_sequence_privilege('authenticated', 'public.organization_team_memberships_id_seq', 'usage') then
    raise exception 'Authenticated organization admins need the team assignment sequence grant.';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and indexname = 'org_team_memberships_user_idx'
  ) or not exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and indexname = 'organization_audit_events_org_time_idx'
  ) then
    raise exception 'Organization operations indexes are missing.';
  end if;

  raise notice 'Organization operations structural/security checks passed.';
end
$test$;
