REVOKE ALL ON FUNCTION public.enforce_agenda_limit() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_event_limit() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.current_plan(uuid) FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.current_plan(_user_id uuid)
RETURNS public.app_plan
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN s.plan = 'free' THEN 'free'::public.app_plan
    WHEN s.status IN ('active','trialing','past_due') THEN s.plan
    WHEN s.status = 'canceled'
      AND s.current_period_end IS NOT NULL
      AND s.current_period_end > now() THEN s.plan
    ELSE 'free'::public.app_plan
  END
  FROM public.subscriptions s
  WHERE s.user_id = _user_id
    AND (auth.uid() IS NULL OR auth.uid() = _user_id)
$$;

REVOKE ALL ON FUNCTION public.current_plan(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_plan(uuid) TO authenticated, service_role;