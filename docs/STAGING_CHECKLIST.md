# OmniAgenda staging quality gate

Do not merge or deploy the draft launch-audit branch until staging is verified. No production accounts, payments, or emails are needed for local tests.

## Local and CI
- `pnpm install --frozen-lockfile`, `pnpm exec tsc --noEmit`, `pnpm build`
- `pnpm test:billing`, `pnpm test:seats`, `pnpm test:org-security`, `pnpm test:auth-links`
- Chromium fixture: run Vite with `VITE_SUPABASE_URL=http://127.0.0.1:54329 VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_smoke_test pnpm dev --port 3100 --strictPort`, install Python Playwright and Chromium, then `python scripts/test-browser-smoke.py`. This validates UI/API contracts, not real Auth or email delivery.

## Real local email capture
- With CLI 2.108.0 and Docker, start a local stack and run `supabase status -o json > /tmp/omni-supabase-status.json`, then `node scripts/test-auth-mailpit.mjs /tmp/omni-supabase-status.json`. Only loopback is accepted; no hosted credentials. Mailpit captures the real Auth emails locally; no messages leave the runner. CI runs this test with the full SQL migration chain. It does not prove delivery through a hosted SMTP provider.

## Cloudflare Worker isolation
The existing `eclipsemeta.com` domain remains on the production Worker. Start with the separate `omniagenda-staging` Worker, whose proposed URL is `https://omniagenda-staging.omniagenda.workers.dev` (not live until deployed). This staging URL is public unless access protection is configured; use only test accounts and data.

After provisioning a separate Supabase project and applying its migrations, build from a clean checkout with these environment variables (publishable key only):

```sh
OMNIAGENDA_STAGE=1 \
  VITE_SUPABASE_URL=https://<staging-project>.supabase.co \
  VITE_SUPABASE_PROJECT_ID=<staging-project> \
  VITE_SUPABASE_PUBLISHABLE_KEY=<staging-publishable-key> \
  pnpm build
```

The staging build rejects the production project reference or secret keys and generates `.output/server/wrangler.json` with the distinct Worker name, no custom domain routes, explicit staging Supabase runtime vars and billing disabled. Inspect the generated name, bindings and public assets before uploading the Worker and all static assets as one deployment. Do not reuse the production Worker or its secrets. Do not copy staging data or configure live billing for this test. Run `node scripts/test-staging-worker.mjs` for offline guard checks. A successful build is not deployment; verify the actual Worker and hosted Auth after deploying.

## Separate Supabase staging project
1. Confirm the canonical staging origin; set Auth Site URL to that HTTPS origin. Add exact redirect URLs for `/verify-email`, `/reset-password`, `/app`, `/auth` on that origin. Do not wildcard unrelated hosts or change production.
2. Enable email signup, mandatory email confirmation, and minimum password length of 8 or stronger. Never disable confirmation to work around delivery issues.
3. Set the Auth confirmation and recovery email templates to the corresponding files under `supabase/templates`. They use RedirectTo, TokenHash and a human-triggered verification step; disable provider link tracking that rewrites or consumes links. Keep token links out of analytics and logs.
4. Set up a verified SMTP sender domain and custom SMTP in the staging Auth dashboard. Configure SPF, DKIM and DMARC with the sender provider; use a separate staging mailbox. The built-in sender is not a general production mail service. Do not commit SMTP credentials.
5. Apply pending migrations in order to staging only. Test old and new accounts, signup, login denied before confirmation, resend, confirmation on a different browser, invalid/expired/reused links, recovery for a known and unknown email, matching/mismatched passwords, successful reset, and rejection of the old password. Open reset URL without a token while signed in: no reset form should appear. Verify actual delivered links and sender identity, spam handling and rate limits.
6. Test account switching, organization permissions, assignment and sharing/removal, analytics and audit feeds with two separate tenants. Verify that all UI RPC calls are available after migration.
7. Run billing with Stripe test keys and test-mode webhooks only; check checkout, seat changes, reconciliation and entitlement access. Never use real cards or live payment webhooks for staging.
8. Server function CSRF middleware is enabled; CI checks valid same-origin calls and rejects cross-site or missing-origin metadata (403). Verify same-origin RPCs behind the actual staging Worker; Stripe signed webhook remains outside this middleware.
9. Record test results and obtain release approval separately. This checklist does not authorize production changes.
