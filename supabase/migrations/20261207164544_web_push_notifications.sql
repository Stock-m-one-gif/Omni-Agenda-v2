-- Additive, service-only device registration and background queue. No changes to existing roles.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'UTC';

CREATE TABLE public.web_push_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  cron_secret text NOT NULL DEFAULT (gen_random_uuid()::text || gen_random_uuid()::text),
  public_key text,
  private_key text,
  app_origin text NOT NULL DEFAULT ''
);
INSERT INTO public.web_push_config(id) VALUES (true);
CREATE TABLE public.web_push_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text UNIQUE NOT NULL,
  p256dh text NOT NULL,
  auth_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  test_at timestamptz,
  CHECK (length(endpoint) <= 2048),
  CHECK (length(p256dh) <= 128 AND length(auth_key) <= 64)
);
CREATE INDEX web_push_devices_user ON public.web_push_devices(user_id);
CREATE TABLE public.web_push_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id uuid NOT NULL REFERENCES public.web_push_devices(id) ON DELETE CASCADE,
  event_id uuid REFERENCES public.events(id) ON DELETE CASCADE,
  dedupe_key text NOT NULL,
  due_at timestamptz NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  lease_until timestamptz,
  delivered_at timestamptz,
  UNIQUE(device_id, dedupe_key)
);
CREATE INDEX web_push_jobs_pending ON public.web_push_jobs(due_at) WHERE delivered_at IS NULL;
ALTER TABLE public.web_push_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_push_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_push_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.web_push_config,public.web_push_devices,public.web_push_jobs FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.web_push_config,public.web_push_devices,public.web_push_jobs TO service_role;

-- Mirror event visibility, deliberately exclude global owner access unless the owner owns/has active membership.
CREATE FUNCTION public.web_push_event_visible(e public.events, uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
 SELECT (e.organization_id IS NULL AND e.user_id=uid)
 OR (e.organization_id IS NOT NULL AND public.is_org_member(e.organization_id,uid)
   AND (e.assigned_to=uid OR public.has_event_perm(e.agenda_id,e.user_id,e.assigned_to,e.type,uid,'view')))
$$;
REVOKE ALL ON FUNCTION public.web_push_event_visible(public.events,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.web_push_event_visible(public.events,uuid) TO service_role;

-- Only enqueue recent reminders; avoid flooding users with old overdue items.
CREATE FUNCTION public.queue_web_push_jobs()
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE inserted integer;
BEGIN
 WITH recipients AS (
   SELECT DISTINCT p.id, p.notification_lead_times,
      CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name=p.timezone)
           THEN p.timezone ELSE 'UTC' END AS tz
   FROM public.profiles p JOIN public.web_push_devices d ON d.user_id=p.id
   WHERE p.notifications_enabled
 ), timed AS (
   SELECT r.id AS uid,e.id AS event_id,e.title,e.description,
      (e.date + CASE WHEN e.time ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
       THEN e.time::time ELSE '09:00'::time END) AT TIME ZONE r.tz AS starts,
      r.notification_lead_times AS leads
   FROM recipients r JOIN public.events e ON e.date BETWEEN current_date-2 AND current_date+2
    AND e.status <> 'completed' AND public.web_push_event_visible(e,r.id)
 ), due AS MATERIALIZED (
   SELECT t.*, l.lead, t.starts-make_interval(mins=>l.lead) AS fire_at,
      t.event_id::text||':reminder:'||l.lead AS dedupe_key, 'reminder'::text AS kind
   FROM timed t CROSS JOIN LATERAL unnest(COALESCE(NULLIF(t.leads,'{}'::int[]),ARRAY[15])) l(lead)
   WHERE l.lead IN (5,15,30,60,1440)
   UNION ALL
   SELECT t.*, NULL::int, t.starts+interval '1 minute', t.event_id::text||':overdue:now','overdue'
   FROM timed t
 ), recent AS MATERIALIZED (
   SELECT * FROM due WHERE fire_at BETWEEN now()-interval '10 minutes' AND now()
 ), bell AS (
   INSERT INTO public.notifications(user_id,event_id,kind,title,body,fire_at,dedupe_key)
   SELECT DISTINCT uid,event_id,kind,
       CASE WHEN kind='overdue' THEN 'Overdue: '||title ELSE 'In '||lead||' min: '||title END,
       description,fire_at,dedupe_key FROM recent
   ON CONFLICT DO NOTHING RETURNING id
 )
 INSERT INTO public.web_push_jobs(device_id,event_id,dedupe_key,due_at)
 SELECT d.id,r.event_id,r.dedupe_key,r.fire_at FROM recent r JOIN public.web_push_devices d
 ON d.user_id=r.uid AND d.created_at<=r.fire_at
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS inserted=ROW_COUNT;
 INSERT INTO public.web_push_jobs(device_id,dedupe_key,due_at)
 SELECT id,'test:'||test_at::text,test_at FROM public.web_push_devices
 WHERE test_at BETWEEN now()-interval '10 minutes' AND now()
 ON CONFLICT DO NOTHING;
 RETURN inserted;
END $$;
REVOKE ALL ON FUNCTION public.queue_web_push_jobs() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.queue_web_push_jobs() TO service_role;

CREATE FUNCTION public.claim_web_push_jobs()
RETURNS TABLE(job_id uuid,device_id uuid,endpoint text,p256dh text,auth_key text,dedupe_key text,attempts int)
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 WITH picked AS (
   SELECT j.id FROM public.web_push_jobs j JOIN public.web_push_devices d ON d.id=j.device_id
   JOIN public.profiles p ON p.id=d.user_id
   LEFT JOIN public.events e ON e.id=j.event_id
   WHERE j.delivered_at IS NULL AND j.attempts<3 AND j.due_at BETWEEN now()-interval '10 minutes' AND now()
    AND (j.lease_until IS NULL OR j.lease_until<now())
    AND (j.event_id IS NULL OR (p.notifications_enabled AND e.status<>'completed'
         AND public.web_push_event_visible(e,d.user_id)))
   ORDER BY j.due_at LIMIT 10 FOR UPDATE OF j SKIP LOCKED
 ), claimed AS (
   UPDATE public.web_push_jobs j SET attempts=j.attempts+1, lease_until=now()+interval '2 minutes'
   FROM picked WHERE j.id=picked.id RETURNING j.*
 )
 SELECT c.id,d.id,d.endpoint,d.p256dh,d.auth_key,c.dedupe_key,c.attempts
 FROM claimed c JOIN public.web_push_devices d ON d.id=c.device_id
$$;
REVOKE ALL ON FUNCTION public.claim_web_push_jobs() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_web_push_jobs() TO service_role;
