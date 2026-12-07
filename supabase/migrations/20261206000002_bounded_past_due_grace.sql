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


-- Keep seat enforcement and seat-usage UI aligned with the same grace policy.
CREATE OR REPLACE FUNCTION public.enforce_seat_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner   uuid;
  v_plan    text;
  v_limit   integer;
  v_used    integer;
BEGIN
  -- Ne s'applique qu'à l'ajout d'un siège : un membre qu'on retire, qu'on
  -- renomme ou dont on change le rôle ne consomme pas de siège supplémentaire.
  IF TG_OP = 'UPDATE'
     AND NOT (OLD.status = 'removed' AND NEW.status <> 'removed') THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'removed' THEN
    RETURN NEW;
  END IF;

  SELECT o.owner_id INTO v_owner
    FROM public.organizations o
   WHERE o.id = NEW.organization_id;

  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'ORGANIZATION_NOT_FOUND' USING ERRCODE = 'foreign_key_violation';
  END IF;

  -- Le propriétaire de l'ORGANISATION passe toujours : il occupe un siège,
  -- mais on ne peut pas lui refuser d'exister dans sa propre organisation.
  IF NEW.user_id IS NOT NULL AND NEW.user_id = v_owner THEN
    RETURN NEW;
  END IF;

  -- Le PLATFORM OWNER — l'exploitant du SaaS, pas un client — n'est soumis à
  -- aucune limite de plan. C'est la même règle que PLATFORM_OWNER_LIMITS dans
  -- src/lib/entitlements.ts:52, appliquée ici pour que la base et le code
  -- disent la même chose. Ne pas confondre avec le propriétaire d'une
  -- organisation, qui est un client normal et paie ses sièges.
  IF public.is_platform_owner(auth.uid()) OR public.is_platform_owner(v_owner) THEN
    RETURN NEW;
  END IF;

  -- ATTENTION : ne PAS utiliser current_plan() ici.
  -- current_plan() est auto-limitée à l'appelant :
  --   AND (auth.uid() IS NULL OR auth.uid() = _user_id OR is_platform_owner(auth.uid()))
  -- Quand un membre invite quelqu'un, auth.uid() est le MEMBRE, pas le
  -- propriétaire — la fonction renvoie alors 'free' pour une organisation
  -- BUSINESS, et le trigger bloque à tort une invitation légitime.
  -- Ce trigger est SECURITY DEFINER : il lit l'abonnement directement, avec la
  -- même logique de résolution que current_plan(), mais sans l'auto-limitation.
  SELECT COALESCE((
    SELECT CASE
      WHEN s.plan = 'free' THEN 'free'
      WHEN s.status = 'trialing' THEN
        CASE WHEN s.trial_end IS NOT NULL AND s.trial_end > now()
             THEN s.plan::text ELSE 'free' END
      WHEN s.status = 'active' THEN s.plan::text
      WHEN s.status = 'past_due' AND s.past_due_since IS NOT NULL
           AND s.past_due_since > now() - interval '7 days' THEN s.plan::text
      WHEN s.status = 'canceled'
        AND s.current_period_end IS NOT NULL
        AND s.current_period_end > now() THEN s.plan::text
      ELSE 'free'
    END
    FROM public.subscriptions s
    WHERE s.user_id = v_owner
  ), 'free') INTO v_plan;

  v_limit := public.plan_seat_limit(v_plan);

  IF v_limit IS NULL THEN
    RETURN NEW;                                   -- illimité
  END IF;

  SELECT count(*) INTO v_used
    FROM public.organization_members m
   WHERE m.organization_id = NEW.organization_id
     AND m.status <> 'removed'
     AND (TG_OP = 'INSERT' OR m.id <> NEW.id);

  IF v_used >= v_limit THEN
    RAISE EXCEPTION
      'PLAN_LIMIT_SEATS: % sièges sur % utilisés. Passez à un plan supérieur pour inviter davantage.',
      v_used, v_limit
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.org_seat_usage(_org uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
  v_plan  text;
  v_limit integer;
  v_used  integer;
  v_op    boolean := public.is_platform_owner(auth.uid());
BEGIN
  IF NOT public.is_org_member(_org, auth.uid()) AND NOT v_op THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT o.owner_id INTO v_owner FROM public.organizations o WHERE o.id = _org;

  SELECT count(*) INTO v_used
    FROM public.organization_members m
   WHERE m.organization_id = _org AND m.status <> 'removed';

  -- Le Platform Owner exploite le SaaS : aucune limite de plan ne le concerne.
  -- enforce_seat_limit() le laisse déjà passer ; sans ce miroir, l'écran lui
  -- affichait « 1 of 1 seat used — upgrade to invite more » et grisait le
  -- bouton, alors que l'invitation aurait fonctionné. La base et l'interface
  -- doivent raconter la même histoire.
  IF v_op OR public.is_platform_owner(v_owner) THEN
    RETURN jsonb_build_object(
      'plan',       'platform_owner',
      'limit',      NULL,
      'used',       v_used,
      'remaining',  NULL,
      'can_invite', true);
  END IF;

  -- Même résolution que current_plan(), sans son auto-limitation à l'appelant.
  SELECT COALESCE((
    SELECT CASE
      WHEN s.plan = 'free' THEN 'free'
      WHEN s.status = 'trialing' THEN
        CASE WHEN s.trial_end IS NOT NULL AND s.trial_end > now()
             THEN s.plan::text ELSE 'free' END
      WHEN s.status = 'active' THEN s.plan::text
      WHEN s.status = 'past_due' AND s.past_due_since IS NOT NULL
           AND s.past_due_since > now() - interval '7 days' THEN s.plan::text
      WHEN s.status = 'canceled'
        AND s.current_period_end IS NOT NULL
        AND s.current_period_end > now() THEN s.plan::text
      ELSE 'free'
    END
    FROM public.subscriptions s
    WHERE s.user_id = v_owner
  ), 'free') INTO v_plan;

  v_limit := public.plan_seat_limit(v_plan);

  RETURN jsonb_build_object(
    'plan',       v_plan,
    'limit',      v_limit,
    'used',       v_used,
    'remaining',  CASE WHEN v_limit IS NULL THEN NULL
                       ELSE GREATEST(v_limit - v_used, 0) END,
    'can_invite', v_limit IS NULL OR v_used < v_limit
  );
END $$;
