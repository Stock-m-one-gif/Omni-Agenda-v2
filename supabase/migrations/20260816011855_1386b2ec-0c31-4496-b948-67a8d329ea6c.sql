CREATE OR REPLACE FUNCTION public.current_plan(_user_id uuid)
 RETURNS app_plan
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.start_pro_trial()
 RETURNS public.subscriptions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.subscriptions;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;

  SELECT * INTO v_row FROM public.subscriptions WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.subscriptions (user_id) VALUES (v_uid) RETURNING * INTO v_row;
  END IF;

  IF v_row.trial_start IS NOT NULL THEN
    RAISE EXCEPTION 'TRIAL_ALREADY_USED: You have already used your free trial.';
  END IF;

  IF v_row.plan <> 'free' THEN
    RAISE EXCEPTION 'TRIAL_NOT_AVAILABLE: You already have a paid plan.';
  END IF;

  UPDATE public.subscriptions
     SET plan = 'pro',
         status = 'trialing',
         billing_cycle = NULL,
         provider = 'trial',
         trial_start = now(),
         trial_end = now() + interval '14 days',
         current_period_start = now(),
         current_period_end = now() + interval '14 days'
   WHERE user_id = v_uid
  RETURNING * INTO v_row;

  INSERT INTO public.subscription_events (user_id, subscription_id, event_type, from_plan, to_plan, provider, metadata)
  VALUES (v_uid, v_row.id, 'trial_started', 'free', 'pro', 'trial', jsonb_build_object('days', 14));

  RETURN v_row;
END $function$;

REVOKE ALL ON FUNCTION public.start_pro_trial() FROM public;
GRANT EXECUTE ON FUNCTION public.start_pro_trial() TO authenticated;