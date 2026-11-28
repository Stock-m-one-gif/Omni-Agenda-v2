-- Plan / status enums
CREATE TYPE public.app_plan AS ENUM ('free', 'pro', 'business');
CREATE TYPE public.subscription_status AS ENUM ('active','trialing','canceled','past_due','expired');
CREATE TYPE public.billing_cycle AS ENUM ('monthly','yearly');

CREATE TABLE public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  plan public.app_plan NOT NULL DEFAULT 'free',
  status public.subscription_status NOT NULL DEFAULT 'active',
  billing_cycle public.billing_cycle,
  provider text,
  provider_customer_id text,
  provider_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  trial_start timestamptz,
  trial_end timestamptz,
  seats integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.subscriptions TO authenticated;
GRANT ALL ON public.subscriptions TO service_role;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own subscription select" ON public.subscriptions
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE INDEX subscriptions_user_id_idx ON public.subscriptions(user_id);
CREATE INDEX subscriptions_provider_sub_idx ON public.subscriptions(provider_subscription_id);

CREATE TRIGGER subscriptions_updated_at
  BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Audit trail of subscription lifecycle changes
CREATE TABLE public.subscription_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  from_plan public.app_plan,
  to_plan public.app_plan,
  provider text,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.subscription_events TO authenticated;
GRANT ALL ON public.subscription_events TO service_role;
ALTER TABLE public.subscription_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own subscription events select" ON public.subscription_events
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE INDEX subscription_events_user_idx ON public.subscription_events(user_id, created_at DESC);

-- Backfill existing users with a free subscription
INSERT INTO public.subscriptions (user_id)
SELECT id FROM auth.users
ON CONFLICT (user_id) DO NOTHING;

-- New signups get a free subscription
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'display_name', split_part(NEW.email, '@', 1)));

  INSERT INTO public.subscriptions (user_id) VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.agendas (user_id, name, description, color, icon) VALUES
    (NEW.id, 'Home', 'Personal home life', '#8b5cf6', 'Home'),
    (NEW.id, 'Work', 'Job and projects', '#3b82f6', 'Briefcase'),
    (NEW.id, 'Personal', 'Self & health', '#ec4899', 'Heart');

  RETURN NEW;
END; $function$;

-- Effective plan resolver (expired / canceled periods fall back to free)
CREATE OR REPLACE FUNCTION public.current_plan(_user_id uuid)
RETURNS public.app_plan
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN s.plan = 'free' THEN 'free'::public.app_plan
    WHEN s.status IN ('active','trialing') THEN s.plan
    WHEN s.status = 'past_due' THEN s.plan
    WHEN s.status = 'canceled'
      AND s.current_period_end IS NOT NULL
      AND s.current_period_end > now() THEN s.plan
    ELSE 'free'::public.app_plan
  END
  FROM public.subscriptions s
  WHERE s.user_id = _user_id
$$;

GRANT EXECUTE ON FUNCTION public.current_plan(uuid) TO authenticated, service_role;

-- Server-side enforcement of free-plan limits
CREATE OR REPLACE FUNCTION public.enforce_agenda_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_plan public.app_plan; v_count integer;
BEGIN
  v_plan := COALESCE(public.current_plan(NEW.user_id), 'free');
  IF v_plan <> 'free' THEN RETURN NEW; END IF;
  SELECT count(*) INTO v_count FROM public.agendas WHERE user_id = NEW.user_id;
  IF v_count >= 3 THEN
    RAISE EXCEPTION 'PLAN_LIMIT_AGENDAS: The Free plan is limited to 3 agendas. Upgrade to Pro for unlimited agendas.';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER enforce_agenda_limit_ins
  BEFORE INSERT ON public.agendas
  FOR EACH ROW EXECUTE FUNCTION public.enforce_agenda_limit();

CREATE OR REPLACE FUNCTION public.enforce_event_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_plan public.app_plan; v_count integer;
BEGIN
  v_plan := COALESCE(public.current_plan(NEW.user_id), 'free');
  IF v_plan <> 'free' THEN RETURN NEW; END IF;
  SELECT count(*) INTO v_count
  FROM public.events
  WHERE user_id = NEW.user_id
    AND date >= date_trunc('month', NEW.date)::date
    AND date < (date_trunc('month', NEW.date) + interval '1 month')::date;
  IF v_count >= 100 THEN
    RAISE EXCEPTION 'PLAN_LIMIT_EVENTS: The Free plan is limited to 100 events per month. Upgrade to Pro for unlimited events.';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER enforce_event_limit_ins
  BEFORE INSERT ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.enforce_event_limit();