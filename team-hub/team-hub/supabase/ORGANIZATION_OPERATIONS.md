# Organization operations — rollout notes

This is the second additive migration after `20261130190000_organization_foundation.sql`.
It is intended for an isolated Supabase development branch only. Do not apply to production until
the migration and RLS tests pass on a disposable project.

## Added capabilities
- **Invitations:** organization owners/admins can create email-bound, expiring, one-time invitations.
  The browser generates a random token and stores only its SHA-256 digest. The invite link can be
  copied and shared manually. This phase does not send email automatically.
- **Multiple team assignments:** an organization member can be assigned to multiple teams with
  an organization-scoped role. Existing profile/team memberships are copied into the new mapping;
  legacy `profiles.team_id` remains untouched.
- **Audit history:** organization profile changes, member changes, invitations, and team assignments
  create append-only audit events. Only organization owners/admins can read the history.
- **Invitation acceptance:** an authenticated user can accept only when their verified Supabase Auth
  email matches the invitation email. The internal acceptance routine is not exposed through the
  Data API schema; the public RPC is SECURITY INVOKER and delegates to the narrowly validated routine.

## Security model
- All new public tables have RLS enabled.
- Anonymous users have no grants.
- Team assignment reads are scoped to active organization members; writes are restricted to org owners/admins.
- Invitation reads are limited to org owners/admins and the invited email address.
- Invitation acceptance checks token digest, email, expiry, revoked/accepted state, and runs atomically.
- Audit writes are trigger-managed; authenticated users cannot insert, update, or delete audit rows.
- No service-role key or secret is used in the browser.

## UI integration status
- Implemented: invite creation form with copyable one-time link (Web Crypto SHA-256 digest).
- Implemented: invitation acceptance route, including email-bound one-time validation.
- Implemented: organization team-assignment editor and activity history table.
- Still required: full active-team context switching across every existing app page; current pages continue using legacy `profiles.team_id`.
- Automatic email delivery requires a separately configured trusted mail provider / Edge Function.

## Validation
1. Apply both organization migrations to a disposable Supabase project/branch.
2. Run `supabase/tests/organization_foundation.sql` and `supabase/tests/organization_operations.sql`.
3. Test as owner, org admin, head coach, coach, analyst, player, invited email, unrelated signed-in user, and anon.
4. Verify cross-organization assignment is rejected by the composite team/org foreign key.
5. Verify invitation acceptance fails for the wrong email, expired token, revoked token, malformed token, and second use.
6. Verify audit rows cannot be forged or modified by authenticated clients.
7. Run Supabase Security and Performance Advisors and review every finding before production.

## Compatibility
The legacy app continues to use `profiles.team_id` for its existing team-scoped pages. The new
organization team assignments are stored independently until the application is refactored to
support switching active team context across every feature. No existing team, player, match, VOD,
or stat row is reassigned by this migration.
