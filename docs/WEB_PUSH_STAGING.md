# Background notification staging rollout

This feature is isolated from production. Use the existing staging Worker `omniagenda-staging` and Supabase project `sozymtnytivzegnneufe`. Do not run this migration against production until real-device acceptance tests are complete. No account, role, subscription or existing calendar data is replaced.

## Backend

Apply `20261207164544_web_push_notifications.sql`, set `web_push_config.app_origin` to the exact staging origin, and deploy `supabase/functions/web-push/index.ts` with gateway JWT verification disabled (the function independently verifies end-user JWTs and authenticates the scheduler with a random private secret). Enable the existing `pg_cron` and `pg_net` extensions. Schedule once per minute:

```sql
select cron.schedule('omniagenda-web-push','* * * * *', $$
  select net.http_post(
    url := 'https://sozymtnytivzegnneufe.supabase.co/functions/v1/web-push',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-omni-cron-secret',(select cron_secret from public.web_push_config where id=true)),
    body := '{}'::jsonb, timeout_milliseconds := 30000
  )
$$);
```

Build with `OMNIAGENDA_STAGE=1` and the staging `VITE_SUPABASE_URL`, `VITE_SUPABASE_PROJECT_ID`, and publishable key. Confirm `.output/server/wrangler.json` names **omniagenda-staging** with no custom routes before running `npx wrangler deploy --config .output/server/wrangler.json` in an authenticated Cloudflare environment.

## Acceptance

1. Open the staging site and sign in with an existing staging account. In Profile & preferences, keep Notifications enabled, then click Enable background alerts. Accept browser permission. If blocked, allow notifications in the browser's site settings.
2. Click Send test in 1 minute, then close the app tab and switch to another page. The test should appear as an OS notification within about two minutes (subject to connectivity, browser and OS policies).
3. On iPhone (iOS 16.4 or later), open the site via Safari, Share → Add to Home Screen, then open from that icon. Enable notifications and repeat with the screen locked. The phone must be powered on and connected. Check notification settings / Focus.
4. Create a staging reminder with the selected lead time, close the app, and check system notification and in-app bell after reopening. Check that another account does not get the reminder. Check signout, permission denial and disable.

`node scripts/test-web-push.mjs` tests SQL isolation, deduplication, timezone, delayed test and the service worker push handler. Real-device delivery is not proven by these tests.

To pause backend dispatch without deleting data, run `select cron.unschedule('omniagenda-web-push');` **on staging only**. Restore the prior staging Worker version if needed. Do not replace production data or change roles.
