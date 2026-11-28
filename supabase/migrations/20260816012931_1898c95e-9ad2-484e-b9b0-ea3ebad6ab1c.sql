-- 1. Status: add 'incomplete'
ALTER TYPE public.subscription_status ADD VALUE IF NOT EXISTS 'incomplete';

-- 2. Subscription lifecycle columns
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS started_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS canceled_at timestamptz,
  ADD COLUMN IF NOT EXISTS ended_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_provider_sub_id_key
  ON public.subscriptions (provider, provider_subscription_id)
  WHERE provider_subscription_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS subscriptions_status_idx ON public.subscriptions (status);
CREATE INDEX IF NOT EXISTS subscriptions_plan_idx ON public.subscriptions (plan);

-- 3. Billing transactions / invoices
CREATE TABLE IF NOT EXISTS public.billing_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  provider text NOT NULL,
  provider_payment_id text,
  provider_invoice_id text,
  amount_cents integer NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'EUR',
  status text NOT NULL DEFAULT 'pending',
  plan public.app_plan,
  billing_cycle public.billing_cycle,
  description text,
  invoice_url text,
  failure_reason text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.billing_transactions TO authenticated;
GRANT ALL ON public.billing_transactions TO service_role;
ALTER TABLE public.billing_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own billing transactions select" ON public.billing_transactions;
CREATE POLICY "own billing transactions select"
  ON public.billing_transactions FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE UNIQUE INDEX IF NOT EXISTS billing_transactions_provider_payment_key
  ON public.billing_transactions (provider, provider_payment_id)
  WHERE provider_payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS billing_transactions_user_idx
  ON public.billing_transactions (user_id, occurred_at DESC);

DROP TRIGGER IF EXISTS billing_transactions_updated_at ON public.billing_transactions;
CREATE TRIGGER billing_transactions_updated_at
  BEFORE UPDATE ON public.billing_transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Webhook idempotency log (backend only)
CREATE TABLE IF NOT EXISTS public.billing_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  event_id text NOT NULL,
  event_type text NOT NULL,
  payload jsonb,
  status text NOT NULL DEFAULT 'received',
  error text,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT ALL ON public.billing_webhook_events TO service_role;
ALTER TABLE public.billing_webhook_events ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS billing_webhook_events_provider_event_key
  ON public.billing_webhook_events (provider, event_id);

-- 5. Roles (ready for a future admin dashboard)
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own roles select" ON public.user_roles;
CREATE POLICY "own roles select"
  ON public.user_roles FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;

-- 6. Admin-only metrics (prepared for a future admin dashboard)
CREATE OR REPLACE FUNCTION public.billing_metrics()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT jsonb_build_object(
    'total_users', (SELECT count(*) FROM public.profiles),
    'free_users', (SELECT count(*) FROM public.subscriptions WHERE plan = 'free'),
    'pro_users', (SELECT count(*) FROM public.subscriptions WHERE plan = 'pro' AND status IN ('active','trialing','past_due')),
    'business_users', (SELECT count(*) FROM public.subscriptions WHERE plan = 'business' AND status IN ('active','trialing','past_due')),
    'active_subscriptions', (SELECT count(*) FROM public.subscriptions WHERE status = 'active' AND plan <> 'free'),
    'trialing_subscriptions', (SELECT count(*) FROM public.subscriptions WHERE status = 'trialing'),
    'canceled_subscriptions', (SELECT count(*) FROM public.subscriptions WHERE status = 'canceled'),
    'failed_payments', (SELECT count(*) FROM public.billing_transactions WHERE status = 'failed'),
    'revenue_cents', (SELECT COALESCE(sum(amount_cents),0) FROM public.billing_transactions WHERE status = 'succeeded'),
    'mrr_cents', (SELECT COALESCE(sum(amount_cents),0) FROM public.billing_transactions
                   WHERE status = 'succeeded' AND occurred_at >= date_trunc('month', now()))
  ) INTO result;

  RETURN result;
END $$;

REVOKE ALL ON FUNCTION public.billing_metrics() FROM public;
GRANT EXECUTE ON FUNCTION public.billing_metrics() TO authenticated, service_role;

-- 7. Notification dedupe safety (no duplicate billing notifications)
CREATE UNIQUE INDEX IF NOT EXISTS notifications_user_dedupe_key
  ON public.notifications (user_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;