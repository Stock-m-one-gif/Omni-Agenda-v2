-- Business is sold per paid seat. Stripe's confirmed subscription quantity is
-- mirrored in subscriptions.seats; inviting someone never starts a charge.
-- One seat for the account owner, plus one per non-removed membership in
-- organizations owned by that account (including pending invitations).
-- This is account-wide: creating another organization cannot multiply capacity.

CREATE OR REPLACE FUNCTION public.billing_seat_capacity(_owner uuid)
RETURNS TABLE(plan text, seat_limit integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT CASE WHEN public.is_platform_owner(_owner) THEN 'platform_owner'
              ELSE COALESCE(s.effective_plan, 'free') END,
         CASE WHEN public.is_platform_owner(_owner) THEN NULL
              WHEN s.effective_plan = 'business' THEN
                LEAST(public.plan_seat_limit('business'), GREATEST(s.seats, 1))
              ELSE 1 END
  FROM (SELECT 1) seed
  LEFT JOIN LATERAL (
    SELECT CASE
      WHEN plan = 'free' THEN 'free'
      WHEN status = 'active' THEN plan::text
      WHEN status = 'trialing' AND trial_end > now() THEN plan::text
      WHEN status = 'past_due' AND past_due_since > now() - interval '7 days' THEN plan::text
      WHEN status = 'canceled' AND current_period_end > now() THEN plan::text
      ELSE 'free' END AS effective_plan, seats
    FROM public.subscriptions WHERE user_id = _owner
  ) s ON true
$$;

CREATE OR REPLACE FUNCTION public.billing_seat_usage(_owner uuid, _exclude uuid DEFAULT NULL)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT 1 + count(*)::integer
    FROM public.organization_members m
    JOIN public.organizations o ON o.id = m.organization_id
   WHERE o.owner_id = _owner
     AND m.user_id IS DISTINCT FROM _owner
     AND m.status IN ('active', 'invited')
     AND m.id IS DISTINCT FROM _exclude
$$;

REVOKE ALL ON FUNCTION public.billing_seat_capacity(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.billing_seat_usage(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_seat_capacity(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.billing_seat_usage(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_seat_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_owner uuid;
  v_limit integer;
  v_used integer;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.organization_id IS DISTINCT FROM NEW.organization_id THEN
    RAISE EXCEPTION 'MEMBERSHIP_ORGANIZATION_IMMUTABLE' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'removed' THEN RETURN NEW; END IF;
  SELECT owner_id INTO v_owner FROM public.organizations WHERE id = NEW.organization_id;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'ORGANIZATION_NOT_FOUND'; END IF;

  IF NEW.user_id IS NOT DISTINCT FROM v_owner THEN RETURN NEW; END IF;
  -- Accepting an already-reserved invitation or editing an existing member
  -- does not consume another seat.
  IF TG_OP = 'UPDATE' AND OLD.status IN ('active', 'invited')
     AND OLD.user_id IS DISTINCT FROM v_owner THEN RETURN NEW; END IF;

  -- Serialize additions across organizations owned by the same billing account.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text, 73684));
  SELECT seat_limit INTO v_limit FROM public.billing_seat_capacity(v_owner);
  IF v_limit IS NULL THEN RETURN NEW; END IF;
  v_used := public.billing_seat_usage(v_owner, NEW.id);
  IF v_used >= v_limit THEN
    RAISE EXCEPTION 'PLAN_LIMIT_SEATS: % of % paid seats used', v_used, v_limit
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS org_members_seat_limit ON public.organization_members;
CREATE TRIGGER org_members_seat_limit
  BEFORE INSERT OR UPDATE OF status, organization_id, user_id ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION public.enforce_seat_limit();

CREATE OR REPLACE FUNCTION public.org_seat_usage(_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_owner uuid;
  v_plan text;
  v_limit integer;
  v_used integer;
BEGIN
  IF NOT public.is_org_member(_org, auth.uid())
     AND NOT public.is_platform_owner(auth.uid()) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  SELECT owner_id INTO v_owner FROM public.organizations WHERE id = _org;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'ORGANIZATION_NOT_FOUND'; END IF;
  SELECT plan, seat_limit INTO v_plan, v_limit FROM public.billing_seat_capacity(v_owner);
  v_used := public.billing_seat_usage(v_owner);
  RETURN jsonb_build_object(
    'plan', v_plan, 'limit', v_limit, 'used', v_used,
    'remaining', CASE WHEN v_limit IS NULL THEN NULL ELSE GREATEST(v_limit - v_used, 0) END,
    'can_invite', v_limit IS NULL OR v_used < v_limit
  );
END $$;

REVOKE ALL ON FUNCTION public.org_seat_usage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_seat_usage(uuid) TO authenticated, service_role;

-- A direct UPDATE must not move unpaid memberships onto an unrelated account.
-- A future trusted ownership-transfer RPC must validate both accounts' capacity.
CREATE OR REPLACE FUNCTION public.guard_org_billing_owner()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF OLD.owner_id IS DISTINCT FROM NEW.owner_id AND current_user IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'OWNERSHIP_TRANSFER_REQUIRES_RPC' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS organizations_guard_billing_owner ON public.organizations;
CREATE TRIGGER organizations_guard_billing_owner
  BEFORE UPDATE OF owner_id ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.guard_org_billing_owner();
