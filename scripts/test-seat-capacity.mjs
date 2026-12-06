import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// A disposable PostgreSQL-engine fixture. No Supabase or Stripe credentials.
const db = new PGlite();
const owner = "00000000-0000-0000-0000-000000000001";
const org1 = "00000000-0000-0000-0000-000000000011";
const org2 = "00000000-0000-0000-0000-000000000012";
try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('test.uid', true), '')::uuid
    $$;
    CREATE TABLE public.subscriptions (
      user_id uuid PRIMARY KEY, plan text, status text, seats int,
      trial_end timestamptz, past_due_since timestamptz, current_period_end timestamptz
    );
    CREATE TABLE public.organizations (id uuid PRIMARY KEY, owner_id uuid NOT NULL);
    CREATE TABLE public.organization_members (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES public.organizations(id),
      user_id uuid, status text NOT NULL DEFAULT 'invited'
    );
    CREATE FUNCTION public.is_platform_owner(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT $1 = '00000000-0000-0000-0000-000000000099'::uuid $$;
    CREATE FUNCTION public.plan_seat_limit(text) RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN $1 = 'business' THEN 25 ELSE 1 END $$;
    CREATE FUNCTION public.is_org_member(uuid, uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT EXISTS (SELECT 1 FROM public.organization_members WHERE organization_id = $1 AND user_id = $2 AND status = 'active')
    $$;
    INSERT INTO public.subscriptions VALUES ('${owner}','business','active',3,NULL,NULL,NULL);
    INSERT INTO public.organizations VALUES ('${org1}','${owner}'), ('${org2}','${owner}');
    SELECT set_config('test.uid','${owner}',false);
  `);
  const migration = await readFile(new URL("../supabase/migrations/20261206000003_paid_seat_capacity.sql", import.meta.url), "utf8");
  await db.exec(migration);
  const first = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  const usage = async () => (await first("SELECT public.org_seat_usage($1) AS info", [org1])).info;
  const add = (org, user = null, status = "invited") => first(
    "INSERT INTO public.organization_members (organization_id,user_id,status) VALUES ($1,$2,$3) RETURNING id", [org, user, status]);
  await add(org1, owner, "active"); await add(org2, owner, "active");
  assert.deepEqual(await usage(), { plan: "business", limit: 3, used: 1, remaining: 2, can_invite: true });
  const invite = await add(org1);
  await add(org2);
  assert.equal((await usage()).used, 3);
  await assert.rejects(add(org2), /PLAN_LIMIT_SEATS/);
  // Acceptance consumes the pending reservation, not an extra seat.
  await db.query("UPDATE public.organization_members SET user_id = $1, status = 'active' WHERE id = $2",
    ["00000000-0000-0000-0000-000000000002", invite.id]);
  assert.equal((await usage()).used, 3);
  await db.query("UPDATE public.organization_members SET status = 'removed' WHERE id = $1", [invite.id]);
  assert.equal((await usage()).remaining, 1);
  await add(org2);
  await assert.rejects(db.query("UPDATE public.organization_members SET organization_id = $1 WHERE id = $2", [org2, invite.id]), /MEMBERSHIP_ORGANIZATION_IMMUTABLE/);
  await db.query("UPDATE public.subscriptions SET seats=5 WHERE user_id=$1", [owner]);
  assert.equal((await usage()).remaining, 2);
  await db.query("UPDATE public.subscriptions SET status='past_due', past_due_since=now()-interval '8 days' WHERE user_id=$1", [owner]);
  assert.equal((await usage()).limit, 1);
  await assert.rejects(add(org1), /PLAN_LIMIT_SEATS/);
  await db.query("UPDATE public.subscriptions SET status='active', seats=25 WHERE user_id=$1", [owner]);
  assert.equal((await usage()).limit, 25);
  // Capacity and usage internals must not be directly accessible to customers.
  const priv = await first("SELECT has_function_privilege('authenticated','public.billing_seat_capacity(uuid)','EXECUTE') AS allowed");
  assert.equal(priv.allowed, false);
  console.log("Seat SQL tests passed: account quota, invitations, acceptance, removal, paid quantity, grace and private helpers.");
} finally { await db.close(); }
