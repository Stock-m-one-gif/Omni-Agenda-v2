CREATE OR REPLACE FUNCTION public.current_plan(_user_id uuid)
 RETURNS app_plan
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN public.has_role(_user_id, 'admin') THEN 'business'::public.app_plan
    ELSE COALESCE((
      SELECT CASE
        WHEN s.plan = 'free' THEN 'free'::public.app_plan
        WHEN s.status = 'trialing' THEN
          CASE WHEN s.trial_end IS NOT NULL AND s.trial_end > now() THEN s.plan ELSE 'free'::public.app_plan END
        WHEN s.status IN ('active','past_due') THEN s.plan
        WHEN s.status = 'canceled'
          AND s.current_period_end IS NOT NULL
          AND s.current_period_end > now() THEN s.plan
        ELSE 'free'::public.app_plan
      END
      FROM public.subscriptions s
      WHERE s.user_id = _user_id
        AND (auth.uid() IS NULL OR auth.uid() = _user_id)
    ), 'free'::public.app_plan)
  END
$function$;

REVOKE ALL ON FUNCTION public.current_plan(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_plan(uuid) TO authenticated, service_role;