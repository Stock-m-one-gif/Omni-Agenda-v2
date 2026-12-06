# OmniAgenda Engineering Audit — 2026-12-06

## Executive assessment

OmniAgenda has a meaningful foundation: centralized plan definitions, server-side entitlement checks, database-enforced agenda/event quotas, RLS hardening migrations, token-based organization invitations, and a dedicated platform-owner role.

It is **not yet safe to call production-ready for paid Business subscriptions**. The largest commercial risk is that the UI/database enforce member seats, but Stripe quantity is not synchronized with the organization's occupied seats. The billing webhook retry path and payment-state entitlements also needed hardening; first-pass fixes are in this branch and require staging validation.

This is a static repository review plus GitHub Actions checks. It is not a penetration test, live Supabase review, Stripe test-mode exercise, or production deployment approval.

## Severity-ranked findings

| Severity | Area | Finding | Status |
|---|---|---|---|
| P0 — launch blocker | Business billing | Stripe Checkout hardcodes quantity = 1; membership invite/removal changes do not synchronize Stripe subscription quantity. A Business customer may consume more seats than billed. | Open |
| P1 — high | Webhook reliability | A failed webhook was permanently treated as a duplicate on retry. | Fixed in this branch; validate in Stripe test mode |
| P1 — high | Entitlements | Stripe unpaid was mapped to past_due, and past_due had no expiry, allowing paid access to continue indefinitely. | Fixed in this branch with terminal unpaid downgrade and a seven-day past_due grace period |
| P1 — high | Deployment | The new SQL migrations are not applied automatically by a code push. Application and database behavior can diverge until they are applied to staging and production. | Operational action required |
| P1 — high | Security configuration | Tauri CSP is configured as null. Review the actual runtime origins/assets and define a restrictive CSP before shipping desktop builds. | Open; do not blindly add a CSP without validating required origins |
| P2 — medium | Paid exports | The analytics page gates export through a server feature check, but the actual export generation is client-side. Treat this as a UX paywall, not a security boundary. | Product decision required |
| P2 — medium | CI quality | The repository had no dedicated TypeScript/build quality gate. A PR workflow was added. The initial TypeScript run exposed many existing errors across team/admin/server-function files, not only the billing changes. | In progress |
| P2 — medium | iOS CI | Two similar IPA workflows automatically ran on pushes to main. | One workflow changed to manual-only in this branch |
| P2 — medium | Configuration docs | .env.example documented Paddle variables while the implementation uses Stripe. | Fixed in this branch |

## Changes made in this branch

1. **Recoverable webhook idempotency**
   - Added a service-role-only SQL RPC that atomically claims new events and reclaims failed or stale processing events.
   - Added a processing lease timestamp and attempt counter.
   - Failed processing returns HTTP 500 so Stripe retries; processed/ignored events remain idempotent.
   - Migration: 20261206000001_webhook_retry_leases.sql.

2. **Payment-state enforcement**
   - Stripe unpaid now maps to expired.
   - past_due receives a bounded seven-day recovery period from the first failed renewal.
   - The database plan resolver, client/server entitlement helper, and organization seat enforcement/readout share the same grace rule.
   - Migration: 20261206000002_bounded_past_due_grace.sql.

3. **Configuration and CI**
   - Replaced stale Paddle examples with Stripe server-only environment variables.
   - Added a CI quality gate for TypeScript and production build.
   - Removed the duplicate automatic iOS build trigger while retaining manual dispatch.

## Important product and engineering decisions still required

### Business seat billing

Before charging real customers per seat, implement a durable quantity synchronization design:

- Define the billable seat formula explicitly (owner included/excluded, pending invitations, suspended members).
- Keep database membership as the source of truth.
- Synchronize Stripe subscription item quantity on invite reservation, invitation revocation, member removal, and organization ownership changes.
- Use an outbox/retry mechanism so a Stripe API outage cannot leave the database and billing quantity permanently inconsistent.
- Make quantity changes idempotent and apply the intended proration policy.
- Reconcile Stripe quantity against database seat usage periodically.
- Test 1, 2, 25 seats, concurrent invitations, failed payments, cancellation, and downgrade cases.

Do not launch Business per-seat billing until this is complete.

### Export entitlements

Exports are generated in the browser from data already visible to the signed-in user. Server feature checks can gate the official UI flow, but cannot make local browser code a strong security boundary. Decide whether this is an acceptable conversion/paywall mechanism or whether export must be generated and authorized server-side.

## Validation and release gates

- [ ] TypeScript check passes with no new errors.
- [ ] Production web build passes.
- [ ] SQL migrations apply cleanly to a staging Supabase project.
- [ ] RLS and SECURITY DEFINER tests pass against staging.
- [ ] Stripe test-mode checkout, subscription update, invoice success/failure, unpaid, cancellation, duplicate webhook, failed webhook retry, and stale-lease recovery pass.
- [ ] Business seat quantity matches occupied seats in Stripe.
- [ ] Tauri desktop CSP and platform builds are verified.
- [ ] iOS build and install path are tested on a real device.
- [ ] Privacy, Terms, billing disclosures, cancellation, tax/VAT, and refund policies are reviewed for launch markets.
- [ ] Production secrets are configured only in the deployment secret store; never commit them.

## Scope limitations

This review did not execute SQL against Supabase, inspect live production data, call Stripe, deploy Cloudflare, run a local build, run a real iOS build, or perform an external penetration test. Passing GitHub CI is necessary but not sufficient for release approval.
