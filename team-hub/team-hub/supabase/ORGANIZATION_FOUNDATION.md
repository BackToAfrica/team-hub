# Organization foundation — rollout notes

This migration is an **additive, non-production branch change**. It is not applied to the connected production Supabase database.

## What it changes
- Creates organization and organization-membership tables.
- Adds a nullable `teams.organization_id` foreign key.
- Creates one organization for each existing team, preserving all team IDs and current `team_id` links.
- Maps current team owners to organization owners.
- Synchronizes organization membership when profiles are created, approved, moved between teams, or assigned a team-scoped staff role.
- Creates an organization workspace for staff.

## Safety and access model
- Organization membership is stored in database rows, not user-editable profile metadata.
- Both new tables have RLS enabled.
- Anonymous users receive no table access.
- Organization profile updates are limited to owner and organization-admin roles.
- The organization member directory shows only profile details already visible within the user's current team. Phase one intentionally maps one legacy team to one organization.

## Required validation before production
1. Apply the migration only to a disposable Supabase project or development branch.
2. Run `supabase/tests/organization_foundation.sql`.
3. Test existing owner, coach, analyst, player, pending member, and platform-admin accounts.
4. Confirm a new team creates an organization and an owner membership.
5. Confirm team changes suspend the old organization membership without changing existing game data.
6. Run the security and performance advisors, then review the existing cross-team staff-read policies before enabling multi-organization onboarding.

## Rollback
Do not drop organization tables or the new team foreign key automatically as part of a production rollback. First restore the previous application build, export organization records, and review whether any new teams or membership records were created after the migration. A rollback script must be generated only after the test migration and data-retention path have been validated.

## Known scope limits
Invitations, multiple-team staff assignments, multi-organization switching, configurable permission templates, and audit events are deliberately not included in this first additive foundation. These need their own migrations, authorization tests, and UI flows.
