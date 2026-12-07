import { createClient } from "npm:@supabase/supabase-js@2.108.2";
import webPush from "npm:web-push@3.6.7";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const json = (body: unknown, status=200, origin="") => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store",
    ...(origin ? {"Access-Control-Allow-Origin": origin, "Vary": "Origin"} : {}),
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS" }
});
function allowedEndpoint(value: unknown): value is string {
  if (typeof value!=="string" || value.length>2048) return false;
  try {
    const u = new URL(value);
    return u.protocol==="https:" && !u.username && !u.password && !u.port && !u.hash &&
      (u.hostname==="fcm.googleapis.com" || u.hostname==="updates.push.services.mozilla.com" ||
       u.hostname==="web.push.apple.com" || u.hostname.endsWith(".push.apple.com") ||
       u.hostname.endsWith(".notify.windows.com"));
  } catch { return false; }
}
const validKey = (v:unknown,n:number) => typeof v==="string" && /^[A-Za-z0-9_-]+$/.test(v) && v.length===n;
async function config() {
  const {data,error}=await db.from("web_push_config").select("*").eq("id",true).single();
  if(error || !data?.app_origin) throw Error("Push not configured");
  if(!data.public_key || !data.private_key){
    const keys=webPush.generateVAPIDKeys();
    const {error:e}=await db.from("web_push_config").update({public_key:keys.publicKey,private_key:keys.privateKey}).eq("id",true).is("public_key",null);
    if(e) throw e;
    const {data:d,error:r}=await db.from("web_push_config").select("*").eq("id",true).single();
    if(r || !d?.private_key) throw Error("VAPID initialization failed");
    return d;
  }
  return data;
}
async function dispatch(cfg: Awaited<ReturnType<typeof config>>) {
  const queued=await db.rpc("queue_web_push_jobs"); if(queued.error) throw queued.error;
  const claimed=await db.rpc("claim_web_push_jobs"); if(claimed.error) throw claimed.error;
  let delivered=0, failed=0, expired=0;
  // Bound outbound IO; generic payload avoids exposing personal calendar details on shared lock screens.
  for(const j of claimed.data ?? []){
    try {
      if(!allowedEndpoint(j.endpoint)) throw Error("Invalid push endpoint");
      const test=j.dedupe_key.startsWith("test:");
      const payload=JSON.stringify({title:"OmniAgenda",body:test?"Test notification: background alerts are working.":"You have an agenda reminder. Open OmniAgenda to view it.",tag:j.job_id});
      const details=webPush.generateRequestDetails({endpoint:j.endpoint,keys:{p256dh:j.p256dh,auth:j.auth_key}},payload,{
        vapidDetails:{subject:cfg.app_origin,publicKey:cfg.public_key,privateKey:cfg.private_key},
        TTL:300,urgency:"high",
      });
      const response=await fetch(details.endpoint,{method:"POST",headers:details.headers,body:details.body,redirect:"error",signal:AbortSignal.timeout(8000)});
      if(response.status===404 || response.status===410){
        const {error}=await db.from("web_push_devices").delete().eq("id",j.device_id);
        if(error) throw error;
        expired++; continue;
      }
      if(!response.ok) throw Error("Push provider rejected request");
      const {error}=await db.from("web_push_jobs").update({delivered_at:new Date().toISOString()}).eq("id",j.job_id);
      if(error) throw error;
      delivered++;
    }catch{ failed++; }
  }
  return {queued:queued.data,claimed:claimed.data?.length??0,delivered,failed,expired};
}
Deno.serve(async req=>{
  let origin="";
  try {
    const cfg=await config();
    const provided=req.headers.get("origin")??"";
    if(provided && provided!==cfg.app_origin) return json({error:"Origin not permitted"},403);
    origin=provided;
    if(req.method==="OPTIONS") return json({},200,origin);
    if(req.method!=="POST") return json({error:"Method not allowed"},405,origin);
    if(req.headers.get("x-omni-cron-secret")===cfg.cron_secret && !origin) return json(await dispatch(cfg));
    if(!origin) return json({error:"Origin required"},403);
    const token=req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
    if(!token) return json({error:"Authentication required"},401,origin);
    const {data:{user},error}=await db.auth.getUser(token);
    if(error || !user?.email_confirmed_at) return json({error:"Authentication required"},401,origin);
    const input=await req.json();
    if(input.action==="config") return json({publicKey:cfg.public_key},200,origin);
    const endpoint=input.endpoint;
    if(!allowedEndpoint(endpoint)) return json({error:"Unsupported push endpoint"},400,origin);
    const existing=await db.from("web_push_devices").select("id,user_id").eq("endpoint",endpoint).maybeSingle();
    if(existing.error) throw existing.error;
    if(input.action==="subscribe"){
      if(!validKey(input.p256dh,87)||!validKey(input.auth,22)) return json({error:"Invalid device keys"},400,origin);
      if(existing.data && existing.data.user_id!==user.id) return json({error:"This device belongs to another account. Reset browser subscription."},409,origin);
      if(!existing.data){
        const count=await db.from("web_push_devices").select("id",{count:"exact",head:true}).eq("user_id",user.id);
        if(count.error) throw count.error;
        if((count.count??0)>=10) return json({error:"Device limit reached"},409,origin);
      }
      const result=existing.data
       ? await db.from("web_push_devices").update({p256dh:input.p256dh,auth_key:input.auth}).eq("id",existing.data.id).eq("user_id",user.id)
       : await db.from("web_push_devices").insert({user_id:user.id,endpoint,p256dh:input.p256dh,auth_key:input.auth});
      if(result.error) throw result.error;
      return json({active:true},200,origin);
    }
    if(input.action==="status") return json({active:existing.data?.user_id===user.id},200,origin);
    if(!existing.data || existing.data.user_id!==user.id) return json({error:"Device not registered"},404,origin);
    if(input.action==="unsubscribe"){
      const {error:e}=await db.from("web_push_devices").delete().eq("id",existing.data.id).eq("user_id",user.id);
      if(e) throw e;
      return json({active:false},200,origin);
    }
    if(input.action==="test"){
      const {error:e}=await db.from("web_push_devices").update({test_at:new Date(Date.now()+60_000).toISOString()}).eq("id",existing.data.id).eq("user_id",user.id);
      if(e) throw e;
      return json({scheduled:true},200,origin);
    }
    return json({error:"Unknown action"},400,origin);
  } catch { return json({error:"Push service unavailable"},500,origin); }
});
