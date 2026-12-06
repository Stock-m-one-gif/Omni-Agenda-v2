# OmniAgenda — follow-up to launch audit (2026-12-06)

## Implementation

- Replaced obsolete TanStack Start `.inputValidator` calls with the installed version's `.validator` API without removing any Zod validation. Root error boundary accepts unknown errors. Added the previously missing MCP package at a pinned version, using the existing pnpm 9 lockfile.
- Business checkout now explicitly purchases 1–25 seats, with the per-user price unchanged. Pro always purchases one seat. The pricing card shows the total price for the selected quantity (before applicable taxes/prorations).
- Existing subscription changes go through Stripe's hosted `subscription_update_confirm` flow. No invitation or member removal automatically charges a payment method. This is a deliberately explicit prepaid capacity model, not automatic usage-triggered invoicing.
- The verified lifecycle webhook reads the latest Stripe subscription, maps configured price IDs to plans and cycles, mirrors quantity to `subscriptions.seats`, and rejects conflicting subscription IDs. Invoice notifications/transactions no longer independently activate subscriptions. Signature verification handles rotated keys and rejects malformed timestamps / JSON.
- Append-only migration `20261206000003_paid_seat_capacity.sql` makes the owner account's paid quantity the capacity across owned organizations. Owner occupies one seat; each non-owner active or invited membership occupies another. A member represented in two organizations consumes two seats. Acceptance doesn't double-count; removal frees existing capacity but does not automatically reduce the bill. A database advisory lock serializes new capacity reservations across the owner's organizations. Platform-owned organizations remain exempt. Direct organization owner-ID changes are blocked for regular clients.
- Seat reductions through the application are rejected while the requested quantity is below reserved seats. Existing over-cap accounts are not automatically offboarded; additional invitations are blocked. Contact owners before enforcing a migration against existing over-cap customers.
- Checkout uses the server's return origin (or configured canonical `APP_ORIGIN`) rather than trusting a caller-provided redirect.

## Local validation

- pnpm 9.15.0 frozen lockfile installation.
- `pnpm exec tsc --noEmit` and `pnpm build` (no TypeScript errors; production build succeeds, with existing module-directive / dependency warnings).
- `pnpm test:billing`: mocked Stripe checkout quantity, price mapping, portal confirmation, customer ownership, webhook signature rotation/replay/tampering.
- `pnpm test:seats`: actual migration in a disposable PGlite PostgreSQL engine, using a minimal synthetic fixture; verifies account-level capacity across organizations, invites, acceptance, removal, subscription quantity and expired grace, and helper privileges.
- Both tests added to the PR quality gate. The fixture does not replace testing the complete Supabase migration chain, live RLS, concurrent transactions, or Stripe sandbox.

## Staging / launch gates (not executed)

1. Apply all new migrations **in staging**, verify existing seats against Stripe's current subscription items and review any accounts exceeding purchased capacity. Do not apply to production until reviewed and reconciled. Test simultaneous last-seat invitations in separate DB sessions and privilege/role attacks. Exercise tenant isolation and actual Supabase RLS, including admin/member role mutations.
2. Configure sandbox Stripe products/prices, webhooks, service role, canonical APP_ORIGIN and STRIPE_PORTAL_CONFIGURATION_ID. Configure the dedicated portal to support the four relevant monthly/yearly prices, quantity changes up to 25 for Business / exactly 1 for Pro, and an explicit proration/payment policy. Confirm expected behavior for increases, decrease at paid-period end, SCA, unpaid invoices, subscription cancellation, and provider retries.
3. Confirm checkout/portal flows on staging and inspect subscription quantity/status and seat usage; test the existing legacy customers and duplicate concurrent checkout sessions. A periodic automated Stripe-to-database reconciliation job and per-subscription serialization are still missing (reading current state reduces but does not eliminate concurrent event ordering races). No automatic member-triggered billing or accounting outbox is introduced in the prepaid model.
4. Full organization ownership-transfer RPCs referenced by the UI are absent from the migration chain. Implement them with capacity validation for both billing accounts before making transfer available; review membership role escalation, existing RLS and offboarding policies.
5. Live notification delivery, desktop CSP, Cloudflare deployment, iOS build/device tests and authenticated browser smoke tests remain separate release gates.
6. Keep the PR draft and do not merge or ship until these staging checks are done.

No real Stripe transaction, production migration, merge or deployment was performed.
