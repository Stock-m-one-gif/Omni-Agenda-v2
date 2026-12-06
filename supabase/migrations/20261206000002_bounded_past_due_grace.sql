-- Bounded payment-recovery grace period.
-- A past_due subscription keeps its paid entitlements for seven days from the
-- first failed renewal, then resolves to Free unless Stripe reports recovery.

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS past_due_since timestamptz;

UPDATE public.subscriptions
   SET past_due_since = COALESCE(updated_at, now())
 WHERE status = 'past_due' AND past_due_since IS NULL;

CREATE OR REPLACE FUNCTION public.track_subscription_past_due_since()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'past_due' THEN
    IF TG_OP = 'UPDATE' AND OLD.status = 'past_due' THEN
      NEW.past_due_since := COALESCE(OLD.past_due_since, NEW.past_due_since, now());
    ELSE
      NEW.past_due_since := COALESCE(NEW.past_due_since, now());
    END IF;
  ELSE
    NEW.past_due_since := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS subscriptions_past_due_since ON public.subscriptions;
CREATE TRIGGER subscriptions_past_due_since
  BEFORE INSERT OR UPDATE OF status, past_due_since ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.track_subscription_past_due_since();

-- Preserve the existing platform-owner-aware resolver and caller scoping.
CREATE OR REPLACE FUNCTION public.current_plan(_user_id uuid)
RETURNS public.app_plan
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT CASE
      WHEN s.plan = 'free' THEN 'free'::public.app_plan
      WHEN s.status = 'trialing' THEN
        CASE WHEN s.trial_end IS NOT NULL AND s.trial_end > now()
             THEN s.plan ELSE 'free'::public.app_plan END
      WHEN s.status = 'active' THEN s.plan
      WHEN s.status = 'past_due' THEN
        CASE WHEN s.past_due_since IS NOT NULL
                   AND s.past_due_since > now() - interval '7 days'
             THEN s.plan ELSE 'free'::public.app_plan END
      WHEN s.status = 'canceled'
           AND s.current_period_end IS NOT NULL
           AND s.current_period_end > now() THEN s.plan
      ELSE 'free'::public.app_plan
    END
    FROM public.subscriptions s
    WHERE s.user_id = _user_id
      AND (auth.uid() IS NULL OR auth.uid() = _user_id OR public.is_platform_owner(auth.uid()))
  ), 'free'::public.app_plan)
$$;

REVOKE ALL ON FUNCTION public.current_plan(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_plan(uuid) TO authenticated, service_role;

COMMENT ON COLUMN public.subscriptions.past_due_since IS
  'Timestamp of the first failed renewal in the current dunning period; paid access expires after seven days.';
