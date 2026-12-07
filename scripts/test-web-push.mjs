import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import vm from "node:vm";
const db = new PGlite({extensions:{pgcrypto}});
const q=(sql,args=[])=>db.query(sql,args);
const one=async(sql,args=[])=>(await q(sql,args)).rows[0];
const uid="00000000-0000-4000-8000-000000000001", other="00000000-0000-4000-8000-000000000002";
try {
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
 CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
 CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb DEFAULT '{}',email_confirmed_at timestamptz);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
 GRANT USAGE ON SCHEMA auth TO authenticated,anon,service_role;`);
 const dir=new URL("../supabase/migrations/",import.meta.url);
 for(const f of (await readdir(dir)).filter(x=>x.endsWith(".sql")).sort()){
   try{await db.exec(await readFile(new URL(f,dir),"utf8"));}
   catch(e){throw Error(f+": "+e.message);}
 }
 for(const id of [uid,other]) await q("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())",[id,id+"@example.invalid"]);
 await q("UPDATE profiles SET timezone='Africa/Casablanca',notification_lead_times=ARRAY[15],notifications_enabled=true");
 await q("INSERT INTO web_push_devices(user_id,endpoint,p256dh,auth_key,created_at) VALUES($1,'https://fcm.googleapis.com/fcm/send/a','test','test',now()-interval '1 hour'),($2,'https://fcm.googleapis.com/fcm/send/b','test','test',now()-interval '1 hour')",[uid,other]);
 const agenda=(await one("SELECT id FROM agendas WHERE user_id=$1 LIMIT 1",[uid])).id;
 const event=(await one(`INSERT INTO events(user_id,agenda_id,title,date,time,type)
 SELECT $1,$2,'Test',((now()+interval '14 minutes') AT TIME ZONE 'Africa/Casablanca')::date,
 to_char((now()+interval '14 minutes') AT TIME ZONE 'Africa/Casablanca','HH24:MI'),'task' RETURNING id`,[uid,agenda])).id;
 await db.exec("SET ROLE authenticated");
 await assert.rejects(q("SELECT * FROM web_push_config"),/permission denied/);
 await assert.rejects(q("SELECT * FROM web_push_devices"),/permission denied/);
 await assert.rejects(q("SELECT queue_web_push_jobs()"),/permission denied/);
 await db.exec("RESET ROLE; SET ROLE service_role");
 assert.equal((await one("SELECT queue_web_push_jobs() AS n")).n,1);
 assert.equal((await one("SELECT queue_web_push_jobs() AS n")).n,0);
 let rows=(await q("SELECT * FROM claim_web_push_jobs()")).rows;
 assert.equal(rows.length,1); assert.equal(rows[0].endpoint,"https://fcm.googleapis.com/fcm/send/a");
 assert.equal((await q("SELECT * FROM claim_web_push_jobs()")).rows.length,0);
 assert.equal((await one("SELECT count(*)::int n FROM notifications WHERE event_id=$1 AND user_id=$2",[event,uid])).n,1);
 assert.equal((await one("SELECT count(*)::int n FROM notifications WHERE event_id=$1 AND user_id=$2",[event,other])).n,0);
 await q("UPDATE web_push_jobs SET delivered_at=now()");
 await q("UPDATE web_push_devices SET test_at=now()-interval '1 second' WHERE user_id=$1",[uid]);
 await q("SELECT queue_web_push_jobs()");
 rows=(await q("SELECT * FROM claim_web_push_jobs()")).rows; assert.equal(rows.length,1); assert(rows[0].dedupe_key.startsWith("test:"));
 // Delayed test delivery and duplicate claim prevention.
 assert.equal((await q("SELECT * FROM claim_web_push_jobs()")).rows.length,0);
 await db.exec("RESET ROLE");
 assert.equal((await one("SELECT count(*)::int n FROM web_push_jobs")).n,2);
 console.log("SQL: isolated tenant, timezone, dedupe, leases, permissions and delayed test passed.");
}finally{await db.close();}
const handlers={}; let seen;
vm.runInNewContext(await readFile(new URL("../public/omni-push-sw.js",import.meta.url),"utf8"),{self:{addEventListener:(type,fn)=>handlers[type]=fn,registration:{showNotification:async(title,options)=>seen={title,options}}}});
let pending; handlers.push({data:{json:()=>({body:"Test",tag:"id"})},waitUntil:p=>pending=p}); await pending;
assert.equal(seen.title,"OmniAgenda"); assert.equal(seen.options.body,"Test"); assert.equal(seen.options.tag,"id");
console.log("Service worker: push handler displays a persistent notification.");
