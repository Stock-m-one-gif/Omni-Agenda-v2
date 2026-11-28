-- =========================================================
-- 1. PLATFORM OWNER / SUPER ADMIN SEPARATION
-- =========================================================
CREATE TYPE public.platform_role AS ENUM ('platform_owner', 'support');

CREATE TABLE public.platform_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.platform_role NOT NULL DEFAULT 'platform_owner',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.platform_roles TO authenticated;
GRANT ALL ON public.platform_roles TO service_role;
ALTER TABLE public.platform_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own platform roles select" ON public.platform_roles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- migrate existing platform admins
INSERT INTO public.platform_roles (user_id, role)
SELECT user_id, 'platform_owner'::public.platform_role
FROM public.user_roles WHERE role = 'admin'
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.is_platform_owner(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.platform_roles
                 WHERE user_id = _user_id AND role = 'platform_owner')
$$;

-- Admin console gate: platform role only (never a subscription plan)
CREATE OR REPLACE FUNCTION public.assert_admin()
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL
     OR NOT (public.is_platform_owner(auth.uid()) OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
END $$;

-- Platform owner is NOT a Business customer: real plan is reported as-is.
CREATE OR REPLACE FUNCTION public.current_plan(_user_id uuid)
RETURNS public.app_plan LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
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
      AND (auth.uid() IS NULL OR auth.uid() = _user_id OR public.is_platform_owner(auth.uid()))
  ), 'free'::public.app_plan)
$$;

-- =========================================================
-- 2. PLAN LIMITS: free 3 / pro 10 / business unlimited
-- =========================================================
CREATE OR REPLACE FUNCTION public.plan_agenda_limit(_plan public.app_plan)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE _plan WHEN 'free' THEN 3 WHEN 'pro' THEN 10 ELSE NULL END
$$;

CREATE OR REPLACE FUNCTION public.enforce_agenda_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_plan public.app_plan; v_limit integer; v_count integer;
BEGIN
  IF public.is_platform_owner(NEW.user_id) THEN RETURN NEW; END IF;
  IF NEW.organization_id IS NOT NULL THEN RETURN NEW; END IF;
  v_plan := COALESCE(public.current_plan(NEW.user_id), 'free');
  v_limit := public.plan_agenda_limit(v_plan);
  IF v_limit IS NULL THEN RETURN NEW; END IF;
  SELECT count(*) INTO v_count FROM public.agendas
   WHERE user_id = NEW.user_id AND organization_id IS NULL;
  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'PLAN_LIMIT_AGENDAS: Your plan is limited to % personal agendas.', v_limit;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.enforce_event_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_plan public.app_plan; v_count integer;
BEGIN
  IF public.is_platform_owner(NEW.user_id) THEN RETURN NEW; END IF;
  v_plan := COALESCE(public.current_plan(NEW.user_id), 'free');
  IF v_plan <> 'free' THEN RETURN NEW; END IF;
  SELECT count(*) INTO v_count FROM public.events
   WHERE user_id = NEW.user_id
     AND date >= date_trunc('month', NEW.date)::date
     AND date < (date_trunc('month', NEW.date) + interval '1 month')::date;
  IF v_count >= 100 THEN
    RAISE EXCEPTION 'PLAN_LIMIT_EVENTS: The Free plan is limited to 100 events per month. Upgrade to Pro for unlimited events.';
  END IF;
  RETURN NEW;
END $$;

-- =========================================================
-- 3. ORGANIZATIONS (Business)
-- =========================================================
CREATE TYPE public.org_role AS ENUM ('owner','admin','manager','member');
CREATE TYPE public.org_member_status AS ENUM ('active','invited','removed');

CREATE TABLE public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  slug text UNIQUE,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organizations TO authenticated;
GRANT ALL ON public.organizations TO service_role;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  role public.org_role NOT NULL DEFAULT 'member',
  status public.org_member_status NOT NULL DEFAULT 'active',
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  invited_at timestamptz,
  joined_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);
CREATE INDEX idx_org_members_org ON public.organization_members(organization_id);
CREATE INDEX idx_org_members_user ON public.organization_members(user_id);
CREATE INDEX idx_org_members_email ON public.organization_members(lower(email));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organization_members TO authenticated;
GRANT ALL ON public.organization_members TO service_role;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.org_role_of(_org uuid, _user uuid)
RETURNS public.org_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.organization_members
   WHERE organization_id = _org AND user_id = _user AND status = 'active'
   LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.is_org_member(_org uuid, _user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.org_role_of(_org, _user) IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION public.org_role_rank(_role public.org_role)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE _role WHEN 'member' THEN 1 WHEN 'manager' THEN 2 WHEN 'admin' THEN 3 WHEN 'owner' THEN 4 ELSE 0 END
$$;

CREATE OR REPLACE FUNCTION public.has_org_min_role(_org uuid, _user uuid, _min public.org_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.org_role_rank(public.org_role_of(_org, _user)) >= public.org_role_rank(_min)
$$;

CREATE POLICY "org members read org" ON public.organizations
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid() OR public.is_org_member(id, auth.uid()));
CREATE POLICY "business users create org" ON public.organizations
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid() AND public.current_plan(auth.uid()) = 'business');
CREATE POLICY "org admins update org" ON public.organizations
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid() OR public.has_org_min_role(id, auth.uid(), 'admin'))
  WITH CHECK (owner_id = auth.uid() OR public.has_org_min_role(id, auth.uid(), 'admin'));
CREATE POLICY "org owner delete org" ON public.organizations
  FOR DELETE TO authenticated USING (owner_id = auth.uid());

CREATE POLICY "org members read members" ON public.organization_members
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_org_member(organization_id, auth.uid()));
CREATE POLICY "org admins add members" ON public.organization_members
  FOR INSERT TO authenticated
  WITH CHECK (public.has_org_min_role(organization_id, auth.uid(), 'admin')
              OR EXISTS (SELECT 1 FROM public.organizations o
                          WHERE o.id = organization_id AND o.owner_id = auth.uid()));
CREATE POLICY "org admins update members" ON public.organization_members
  FOR UPDATE TO authenticated
  USING (public.has_org_min_role(organization_id, auth.uid(), 'admin'))
  WITH CHECK (public.has_org_min_role(organization_id, auth.uid(), 'admin'));
CREATE POLICY "org admins remove members" ON public.organization_members
  FOR DELETE TO authenticated
  USING (public.has_org_min_role(organization_id, auth.uid(), 'admin'));

CREATE TRIGGER organizations_updated_at BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER organization_members_updated_at BEFORE UPDATE ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- organization activity history
CREATE TABLE public.organization_activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text,
  target_id uuid,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_org_activity_org_created ON public.organization_activity_logs(organization_id, created_at DESC);
GRANT SELECT, INSERT ON public.organization_activity_logs TO authenticated;
GRANT ALL ON public.organization_activity_logs TO service_role;
ALTER TABLE public.organization_activity_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org members read activity" ON public.organization_activity_logs
  FOR SELECT TO authenticated USING (public.is_org_member(organization_id, auth.uid()));
CREATE POLICY "org members write activity" ON public.organization_activity_logs
  FOR INSERT TO authenticated
  WITH CHECK (actor_id = auth.uid() AND public.is_org_member(organization_id, auth.uid()));

-- =========================================================
-- 4. SHARED AGENDAS + TASK ASSIGNMENT
-- =========================================================
ALTER TABLE public.agendas
  ADD COLUMN organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  ADD COLUMN is_shared boolean NOT NULL DEFAULT false;
CREATE INDEX idx_agendas_org ON public.agendas(organization_id);

CREATE POLICY "org members read shared agendas" ON public.agendas
  FOR SELECT TO authenticated
  USING (organization_id IS NOT NULL AND public.is_org_member(organization_id, auth.uid()));
CREATE POLICY "org managers write shared agendas" ON public.agendas
  FOR INSERT TO authenticated
  WITH CHECK (organization_id IS NOT NULL
              AND public.has_org_min_role(organization_id, auth.uid(), 'manager')
              AND user_id = auth.uid());
CREATE POLICY "org managers update shared agendas" ON public.agendas
  FOR UPDATE TO authenticated
  USING (organization_id IS NOT NULL AND public.has_org_min_role(organization_id, auth.uid(), 'manager'))
  WITH CHECK (organization_id IS NOT NULL AND public.has_org_min_role(organization_id, auth.uid(), 'manager'));

ALTER TABLE public.events
  ADD COLUMN organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  ADD COLUMN assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN assigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN assigned_at timestamptz,
  ADD COLUMN completed_at timestamptz;
CREATE INDEX idx_events_org ON public.events(organization_id);
CREATE INDEX idx_events_assigned ON public.events(assigned_to);

CREATE POLICY "org members read org events" ON public.events
  FOR SELECT TO authenticated
  USING (assigned_to = auth.uid()
         OR (organization_id IS NOT NULL AND public.is_org_member(organization_id, auth.uid())));
CREATE POLICY "org managers create org events" ON public.events
  FOR INSERT TO authenticated
  WITH CHECK (organization_id IS NOT NULL
              AND public.has_org_min_role(organization_id, auth.uid(), 'manager')
              AND user_id = auth.uid());
CREATE POLICY "assignee or manager updates org events" ON public.events
  FOR UPDATE TO authenticated
  USING (assigned_to = auth.uid()
         OR (organization_id IS NOT NULL AND public.has_org_min_role(organization_id, auth.uid(), 'manager')))
  WITH CHECK (assigned_to = auth.uid()
         OR (organization_id IS NOT NULL AND public.has_org_min_role(organization_id, auth.uid(), 'manager')));
CREATE POLICY "org managers delete org events" ON public.events
  FOR DELETE TO authenticated
  USING (organization_id IS NOT NULL AND public.has_org_min_role(organization_id, auth.uid(), 'manager'));

-- =========================================================
-- 5. PROMO CODES
-- =========================================================
CREATE TYPE public.discount_type AS ENUM ('percent','fixed');

CREATE TABLE public.promo_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  description text,
  target_plan public.app_plan NOT NULL DEFAULT 'pro',
  discount_type public.discount_type NOT NULL DEFAULT 'percent',
  discount_value numeric NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  duration_months integer CHECK (duration_months IS NULL OR duration_months > 0),
  starts_at timestamptz,
  expires_at timestamptz,
  max_uses integer CHECK (max_uses IS NULL OR max_uses > 0),
  max_uses_per_user integer NOT NULL DEFAULT 1 CHECK (max_uses_per_user > 0),
  new_users_only boolean NOT NULL DEFAULT false,
  min_amount_cents integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  uses_count integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.promo_codes TO authenticated;
GRANT ALL ON public.promo_codes TO service_role;
ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "platform owners read promo codes" ON public.promo_codes
  FOR SELECT TO authenticated
  USING (public.is_platform_owner(auth.uid()) OR public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER promo_codes_updated_at BEFORE UPDATE ON public.promo_codes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.promo_code_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promo_code_id uuid NOT NULL REFERENCES public.promo_codes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  plan public.app_plan,
  discount_applied_cents integer,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_promo_redemptions_code ON public.promo_code_redemptions(promo_code_id);
CREATE INDEX idx_promo_redemptions_user ON public.promo_code_redemptions(user_id);
GRANT SELECT ON public.promo_code_redemptions TO authenticated;
GRANT ALL ON public.promo_code_redemptions TO service_role;
ALTER TABLE public.promo_code_redemptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own or owner read redemptions" ON public.promo_code_redemptions
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_owner(auth.uid()) OR public.has_role(auth.uid(), 'admin'));

-- server-side validation
CREATE OR REPLACE FUNCTION public.validate_promo_code(_code text, _plan public.app_plan)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.promo_codes; uid uuid := auth.uid(); user_uses int; created timestamptz;
BEGIN
  IF uid IS NULL THEN RETURN jsonb_build_object('valid', false, 'reason', 'NOT_AUTHENTICATED'); END IF;
  SELECT * INTO c FROM public.promo_codes WHERE upper(code) = upper(trim(_code));
  IF NOT FOUND THEN RETURN jsonb_build_object('valid', false, 'reason', 'CODE_NOT_FOUND'); END IF;
  IF NOT c.active THEN RETURN jsonb_build_object('valid', false, 'reason', 'CODE_INACTIVE'); END IF;
  IF c.starts_at IS NOT NULL AND c.starts_at > now() THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'CODE_NOT_STARTED'); END IF;
  IF c.expires_at IS NOT NULL AND c.expires_at <= now() THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'CODE_EXPIRED'); END IF;
  IF c.target_plan <> _plan THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'CODE_WRONG_PLAN'); END IF;
  IF c.max_uses IS NOT NULL AND c.uses_count >= c.max_uses THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'CODE_EXHAUSTED'); END IF;
  SELECT count(*) INTO user_uses FROM public.promo_code_redemptions
    WHERE promo_code_id = c.id AND user_id = uid;
  IF user_uses >= c.max_uses_per_user THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'CODE_ALREADY_USED'); END IF;
  IF c.new_users_only THEN
    SELECT created_at INTO created FROM public.profiles WHERE id = uid;
    IF created IS NULL OR created < now() - interval '30 days' THEN
      RETURN jsonb_build_object('valid', false, 'reason', 'CODE_NEW_USERS_ONLY'); END IF;
  END IF;
  RETURN jsonb_build_object(
    'valid', true, 'id', c.id, 'code', c.code, 'target_plan', c.target_plan,
    'discount_type', c.discount_type, 'discount_value', c.discount_value,
    'duration_months', c.duration_months);
END $$;

CREATE OR REPLACE FUNCTION public.redeem_promo_code(_code text, _plan public.app_plan, _amount_cents integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb; c public.promo_codes; uid uuid := auth.uid(); discount int;
BEGIN
  v := public.validate_promo_code(_code, _plan);
  IF NOT (v->>'valid')::boolean THEN RETURN v; END IF;
  SELECT * INTO c FROM public.promo_codes WHERE id = (v->>'id')::uuid FOR UPDATE;
  IF c.max_uses IS NOT NULL AND c.uses_count >= c.max_uses THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'CODE_EXHAUSTED'); END IF;
  discount := CASE WHEN c.discount_type = 'percent'
                   THEN floor(COALESCE(_amount_cents,0) * c.discount_value / 100.0)
                   ELSE floor(c.discount_value * 100) END;
  INSERT INTO public.promo_code_redemptions (promo_code_id, user_id, plan, discount_applied_cents,
    subscription_id)
  VALUES (c.id, uid, _plan, discount,
    (SELECT id FROM public.subscriptions WHERE user_id = uid));
  UPDATE public.promo_codes SET uses_count = uses_count + 1 WHERE id = c.id;
  RETURN v || jsonb_build_object('redeemed', true, 'discount_cents', discount);
END $$;

-- owner-only promo management
CREATE OR REPLACE FUNCTION public.admin_upsert_promo_code(_payload jsonb)
RETURNS public.promo_codes LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.promo_codes;
BEGIN
  PERFORM public.assert_admin();
  INSERT INTO public.promo_codes AS p (
    id, code, description, target_plan, discount_type, discount_value, duration_months,
    starts_at, expires_at, max_uses, max_uses_per_user, new_users_only, min_amount_cents,
    active, created_by)
  VALUES (
    COALESCE((_payload->>'id')::uuid, gen_random_uuid()),
    upper(trim(_payload->>'code')),
    NULLIF(_payload->>'description',''),
    COALESCE((_payload->>'target_plan')::public.app_plan, 'pro'),
    COALESCE((_payload->>'discount_type')::public.discount_type, 'percent'),
    COALESCE((_payload->>'discount_value')::numeric, 0),
    NULLIF(_payload->>'duration_months','')::int,
    NULLIF(_payload->>'starts_at','')::timestamptz,
    NULLIF(_payload->>'expires_at','')::timestamptz,
    NULLIF(_payload->>'max_uses','')::int,
    COALESCE(NULLIF(_payload->>'max_uses_per_user','')::int, 1),
    COALESCE((_payload->>'new_users_only')::boolean, false),
    COALESCE(NULLIF(_payload->>'min_amount_cents','')::int, 0),
    COALESCE((_payload->>'active')::boolean, true),
    auth.uid())
  ON CONFLICT (id) DO UPDATE SET
    code = EXCLUDED.code, description = EXCLUDED.description, target_plan = EXCLUDED.target_plan,
    discount_type = EXCLUDED.discount_type, discount_value = EXCLUDED.discount_value,
    duration_months = EXCLUDED.duration_months, starts_at = EXCLUDED.starts_at,
    expires_at = EXCLUDED.expires_at, max_uses = EXCLUDED.max_uses,
    max_uses_per_user = EXCLUDED.max_uses_per_user, new_users_only = EXCLUDED.new_users_only,
    min_amount_cents = EXCLUDED.min_amount_cents, active = EXCLUDED.active
  RETURNING * INTO r;
  PERFORM public.admin_log_action('promo_code_upsert', 'promo_code', r.id, to_jsonb(r));
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.admin_set_promo_active(_id uuid, _active boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_admin();
  UPDATE public.promo_codes SET active = _active WHERE id = _id;
  PERFORM public.admin_log_action('promo_code_toggle', 'promo_code', _id, jsonb_build_object('active', _active));
END $$;

CREATE OR REPLACE FUNCTION public.admin_delete_promo_code(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_admin();
  DELETE FROM public.promo_codes WHERE id = _id;
  PERFORM public.admin_log_action('promo_code_delete', 'promo_code', _id, NULL);
END $$;

CREATE OR REPLACE FUNCTION public.admin_list_promo_codes(_search text DEFAULT NULL, _limit integer DEFAULT 50, _offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE rows jsonb; total bigint; lim int := least(greatest(coalesce(_limit,50),1),100);
BEGIN
  PERFORM public.assert_admin();
  SELECT count(*) INTO total FROM public.promo_codes
   WHERE (_search IS NULL OR _search = '' OR code ILIKE '%'||_search||'%');
  WITH base AS (
    SELECT p.*, (SELECT count(*) FROM public.promo_code_redemptions r WHERE r.promo_code_id = p.id) AS redemptions
      FROM public.promo_codes p
     WHERE (_search IS NULL OR _search = '' OR p.code ILIKE '%'||_search||'%')
     ORDER BY p.created_at DESC LIMIT lim OFFSET greatest(coalesce(_offset,0),0))
  SELECT COALESCE(jsonb_agg(to_jsonb(base)), '[]'::jsonb) INTO rows FROM base;
  RETURN jsonb_build_object('rows', rows, 'total', total);
END $$;

CREATE OR REPLACE FUNCTION public.admin_promo_redemptions(_promo_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE rows jsonb;
BEGIN
  PERFORM public.assert_admin();
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
     'id', r.id, 'user_id', r.user_id, 'email', u.email::text,
     'plan', r.plan, 'discount_applied_cents', r.discount_applied_cents,
     'created_at', r.created_at) ORDER BY r.created_at DESC), '[]'::jsonb)
    INTO rows
    FROM public.promo_code_redemptions r LEFT JOIN auth.users u ON u.id = r.user_id
   WHERE r.promo_code_id = _promo_id;
  RETURN rows;
END $$;

-- =========================================================
-- 6. TRIAL: 7 DAYS, ONE PER ACCOUNT
-- =========================================================
CREATE OR REPLACE FUNCTION public.start_pro_trial()
RETURNS public.subscriptions LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_row public.subscriptions;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  SELECT * INTO v_row FROM public.subscriptions WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.subscriptions (user_id) VALUES (v_uid) RETURNING * INTO v_row;
  END IF;
  IF v_row.trial_start IS NOT NULL THEN
    RAISE EXCEPTION 'TRIAL_ALREADY_USED: You have already used your free trial.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.subscription_events
              WHERE user_id = v_uid AND event_type = 'trial_started') THEN
    RAISE EXCEPTION 'TRIAL_ALREADY_USED: You have already used your free trial.';
  END IF;
  IF v_row.plan <> 'free' THEN
    RAISE EXCEPTION 'TRIAL_NOT_AVAILABLE: You already have a paid plan.';
  END IF;
  UPDATE public.subscriptions
     SET plan = 'pro', status = 'trialing', billing_cycle = NULL, provider = 'trial',
         trial_start = now(), trial_end = now() + interval '7 days',
         current_period_start = now(), current_period_end = now() + interval '7 days'
   WHERE user_id = v_uid RETURNING * INTO v_row;
  INSERT INTO public.subscription_events (user_id, subscription_id, event_type, from_plan, to_plan, provider, metadata)
  VALUES (v_uid, v_row.id, 'trial_started', 'free', 'pro', 'trial', jsonb_build_object('days', 7));
  RETURN v_row;
END $$;

-- expire finished trials (idempotent, callable by server/cron)
CREATE OR REPLACE FUNCTION public.expire_finished_trials()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  WITH done AS (
    UPDATE public.subscriptions
       SET plan = 'free', status = 'expired', ended_at = now()
     WHERE status = 'trialing' AND trial_end IS NOT NULL AND trial_end <= now()
     RETURNING id, user_id)
  INSERT INTO public.subscription_events (user_id, subscription_id, event_type, from_plan, to_plan, provider)
  SELECT user_id, id, 'trial_expired', 'pro', 'free', 'trial' FROM done;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- =========================================================
-- 7. ADMIN OVERVIEW EXTRAS
-- =========================================================
CREATE OR REPLACE FUNCTION public.admin_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE base jsonb; extra jsonb;
BEGIN
  PERFORM public.assert_admin();
  base := public.billing_metrics();
  SELECT jsonb_build_object(
    'past_due_subscriptions', (SELECT count(*) FROM public.subscriptions WHERE status = 'past_due'),
    'incomplete_subscriptions', (SELECT count(*) FROM public.subscriptions WHERE status = 'incomplete'),
    'expired_subscriptions', (SELECT count(*) FROM public.subscriptions WHERE status = 'expired'),
    'active_users_30d', (SELECT count(DISTINCT user_id) FROM public.activity_logs WHERE created_at > now() - interval '30 days'),
    'new_users_30d', (SELECT count(*) FROM public.profiles WHERE created_at > now() - interval '30 days'),
    'revenue_year_cents', (SELECT COALESCE(sum(amount_cents),0) FROM public.billing_transactions
        WHERE status = 'succeeded' AND occurred_at >= date_trunc('year', now())),
    'total_agendas', (SELECT count(*) FROM public.agendas),
    'total_events', (SELECT count(*) FROM public.events),
    'organizations', (SELECT count(*) FROM public.organizations),
    'promo_codes_active', (SELECT count(*) FROM public.promo_codes WHERE active),
    'promo_redemptions', (SELECT count(*) FROM public.promo_code_redemptions)
  ) INTO extra;
  RETURN base || extra;
END $$;

CREATE OR REPLACE FUNCTION public.billing_metrics()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_admin();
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

-- team productivity analytics (real data, org-scoped)
CREATE OR REPLACE FUNCTION public.org_team_analytics(_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  IF NOT public.is_org_member(_org, auth.uid()) THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
  SELECT jsonb_build_object(
    'members', (SELECT count(*) FROM public.organization_members WHERE organization_id = _org AND status = 'active'),
    'tasks_total', (SELECT count(*) FROM public.events WHERE organization_id = _org),
    'tasks_completed', (SELECT count(*) FROM public.events WHERE organization_id = _org AND status = 'completed'),
    'tasks_pending', (SELECT count(*) FROM public.events WHERE organization_id = _org AND status <> 'completed'),
    'tasks_overdue', (SELECT count(*) FROM public.events WHERE organization_id = _org AND status <> 'completed' AND date < current_date),
    'per_member', (SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) FROM (
        SELECT m.user_id, p.display_name, m.role,
               count(e.*) FILTER (WHERE e.id IS NOT NULL) AS assigned,
               count(e.*) FILTER (WHERE e.status = 'completed') AS completed,
               count(e.*) FILTER (WHERE e.status <> 'completed' AND e.date < current_date) AS overdue
          FROM public.organization_members m
          LEFT JOIN public.profiles p ON p.id = m.user_id
          LEFT JOIN public.events e ON e.assigned_to = m.user_id AND e.organization_id = _org
         WHERE m.organization_id = _org AND m.status = 'active'
         GROUP BY m.user_id, p.display_name, m.role) x),
    'activity_series', (SELECT COALESCE(jsonb_agg(y ORDER BY y.day), '[]'::jsonb) FROM (
        SELECT to_char(d.day,'YYYY-MM-DD') AS day,
               (SELECT count(*) FROM public.events e WHERE e.organization_id = _org AND e.created_at::date = d.day) AS created,
               (SELECT count(*) FROM public.events e WHERE e.organization_id = _org AND e.completed_at::date = d.day) AS completed
          FROM generate_series(current_date - 29, current_date, interval '1 day') AS d(day)) y)
  ) INTO result;
  RETURN result;
END $$;