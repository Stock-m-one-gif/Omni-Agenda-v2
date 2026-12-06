import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const db = new PGlite({extensions:{pgcrypto}});
const ids = Array.from({length: 6},(_,i)=>"00000000-0000-0000-0000-"+String(i+1).padStart(12,"0"));
const [owner,admin,member,outsider,org,agenda]=ids;
const query = (sql,params=[])=>db.query(sql,params);
const one = async(sql,params=[]) => (await query(sql,params)).rows[0];
const as = async (id) => { await db.exec("RESET ROLE"); await query("SELECT set_config('test.uid',$1,false)",[id]); await db.exec("SET ROLE authenticated"); };
try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA extensions;
    CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb DEFAULT '{}',email_confirmed_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated,anon,service_role;
  `);
  const path = new URL("../supabase/migrations/",import.meta.url);
  for (const filename of (await readdir(path)).filter(f=>f.endsWith(".sql")).sort()) {
    try { await db.exec(await readFile(new URL(filename,path),"utf8")); }
    catch(e){ throw new Error("Migration "+filename+": "+e.message,{cause:e}); }
  }
  for(const [i,id] of ids.slice(0,4).entries()) await query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ($1,$2,now())",[id,`u${i}@example.com`]);
  await query("UPDATE subscriptions SET plan='business',status='active',seats=3 WHERE user_id=$1",[owner]);
  await as(owner);
  await query("INSERT INTO organizations(id,owner_id,name) VALUES ($1,$2,'Org')",[org,owner]);
  assert.equal((await one("SELECT role FROM organization_members WHERE organization_id=$1 AND user_id=$2",[org,owner])).role,"owner");
  let invitation = (await one("SELECT create_org_invitation($1,$2,'admin') AS v",[org,"u1@example.com"])).v;
  await as(admin);
  assert.equal((await one("SELECT accept_org_invitation($1) AS v",[invitation.token])).v.ok,true);
  await as(owner);
  invitation = (await one("SELECT create_org_invitation($1,$2,'member') AS v",[org,"u2@example.com"])).v;
  const refreshed = (await one("SELECT create_org_invitation($1,$2,'member') AS v",[org,"u2@example.com"])).v;
  assert.notEqual(refreshed.token,invitation.token);
  await as(outsider);
  assert.equal((await one("SELECT accept_org_invitation($1) AS v",[refreshed.token])).v.ok,false);
  await as(member);
  assert.equal((await one("SELECT accept_org_invitation($1) AS v",[refreshed.token])).v.ok,true);
  await as(admin);
  const own = (await one("SELECT id FROM organization_members WHERE organization_id=$1 AND user_id=$2",[org,owner])).id;
  await assert.rejects(query("SELECT invite_token FROM organization_members"),/permission denied/);
  await assert.rejects(query("UPDATE organization_members SET role='owner' WHERE user_id=$1",[admin]),/permission denied/);
  await assert.rejects(query("DELETE FROM organization_members WHERE user_id=$1",[owner]),/permission denied/);
  await assert.rejects(query("INSERT INTO organization_members(organization_id,user_id,role) VALUES ($1,$2,'owner')",[org,outsider]),/permission denied/);
  await assert.rejects(query("SELECT change_org_member_role($1,$2,'member')",[org,own]),/INVALID_ROLE/);
  await query("INSERT INTO agendas(id,user_id,organization_id,name) VALUES ($1,$2,$3,'Shared')",[agenda,admin,org]);
  const evt = (await one("INSERT INTO events(user_id,agenda_id,organization_id,title,date,assigned_to) VALUES($1,$2,$3,'Private org task',current_date,$4) RETURNING id",[admin,agenda,org,member])).id;
  await as(member);
  assert.equal((await one("SELECT count(*)::int AS n FROM events WHERE id=$1",[evt])).n,1);
  await as(outsider);
  assert.equal((await one("SELECT count(*)::int AS n FROM events WHERE id=$1",[evt])).n,0);
  await db.exec("RESET ROLE");
  await query("INSERT INTO agenda_permissions(organization_id,agenda_id,user_id,permissions) VALUES ($1,$2,$3,ARRAY['events.view_all','events.edit_all'])",[org,agenda,member]);
  await assert.rejects(query("INSERT INTO agenda_permissions(organization_id,agenda_id,user_id,permissions) VALUES ($1,(SELECT id FROM agendas WHERE user_id=$2 AND organization_id IS NULL LIMIT 1),$3,ARRAY['events.view_all'])",[org,outsider,owner]),/AGENDA_GRANT_TENANT_MISMATCH/);
  // Simulate stale grants and assignments that survived a legacy offboarding.
  await query("DELETE FROM organization_members WHERE organization_id=$1 AND user_id=$2",[org,member]);
  await as(member);
  assert.equal((await one("SELECT count(*)::int AS n FROM events WHERE id=$1",[evt])).n,0);
  assert.equal((await query("UPDATE events SET title='stolen' WHERE id=$1",[evt])).affectedRows,0);
  await as(admin);
  await assert.rejects(query("UPDATE agendas SET organization_id=NULL WHERE id=$1",[agenda]),/AGENDA_TENANT_IMMUTABLE/);
  await query("SELECT unshare_agenda($1)",[agenda]);
  assert.equal((await one("SELECT organization_id FROM events WHERE id=$1",[evt])).organization_id,null);
  await as(owner);
  const target=(await one("SELECT id FROM organization_members WHERE organization_id=$1 AND user_id=$2",[org,admin])).id;
  assert.equal((await one("SELECT preview_ownership_transfer($1,$2) AS v",[org,target])).v.reason,"TARGET_BUSINESS_REQUIRED");
  await db.exec("RESET ROLE");
  await query("UPDATE subscriptions SET plan='business',status='active',seats=1 WHERE user_id=$1",[admin]);
  await as(owner);
  assert.equal((await one("SELECT transfer_org_ownership($1,$2) AS v",[org,target])).v.reason,"PLAN_LIMIT_SEATS");
  await db.exec("RESET ROLE");
  await query("UPDATE subscriptions SET seats=3 WHERE user_id=$1",[admin]);
  await as(outsider);
  assert.equal((await one("SELECT transfer_org_ownership($1,$2) AS v",[org,target])).v.reason,"NOT_AUTHORIZED");
  await as(owner);
  assert.equal((await one("SELECT transfer_org_ownership($1,$2) AS v",[org,target])).v.ok,true);
  assert.equal((await one("SELECT owner_id FROM organizations WHERE id=$1",[org])).owner_id,admin);
  assert.equal((await one("SELECT role FROM organization_members WHERE user_id=$1 AND organization_id=$2",[owner,org])).role,"admin");
  await as(admin);
  assert.equal((await one("SELECT role FROM organization_members WHERE user_id=$1 AND organization_id=$2",[admin,org])).role,"owner");
  console.log("Organization security: full migration replay, real authenticated RLS, owner bootstrap, role protection, invitation refresh, tenant isolation, unsharing and paid-capacity ownership transfer passed.");
} finally { await db.close(); }
