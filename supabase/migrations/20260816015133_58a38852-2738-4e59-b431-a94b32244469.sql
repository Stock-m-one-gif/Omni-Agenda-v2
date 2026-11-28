-- ============ Admin audit log ============
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL,
  target_type text,
  target_id uuid,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.admin_audit_logs TO authenticated;
GRANT ALL ON public.admin_audit_logs TO service_role;

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admins read audit logs"
ON public.admin_audit_logs FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

CREATE INDEX IF NOT EXISTS admin_audit_logs_created_idx ON public.admin_audit_logs (created_at DESC);

-- helpful indexes for admin listings
CREATE INDEX IF NOT EXISTS billing_transactions_occurred_idx ON public.billing_transactions (occurred_at DESC);
CREATE INDEX IF NOT EXISTS billing_transactions_status_idx ON public.billing_transactions (status);
CREATE INDEX IF NOT EXISTS subscription_events_created_idx ON public.subscription_events (created_at DESC);
CREATE INDEX IF NOT EXISTS subscriptions_plan_status_idx ON public.subscriptions (plan, status);
CREATE INDEX IF NOT EXISTS activity_logs_user_created_idx ON public.activity_logs (user_id, created_at DESC);

-- ============ guard helper ============
CREATE OR REPLACE FUNCTION public.assert_admin()
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.assert_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assert_admin() TO authenticated, service_role;

-- ============ audit writer ============
CREATE OR REPLACE FUNCTION public.admin_log_action(_action text, _target_type text DEFAULT NULL, _target_id uuid DEFAULT NULL, _details jsonb DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_admin();
  INSERT INTO public.admin_audit_logs (admin_id, action, target_type, target_id, details)
  VALUES (auth.uid(), _action, _target_type, _target_id, _details);
END $$;

REVOKE ALL ON FUNCTION public.admin_log_action(text, text, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_log_action(text, text, uuid, jsonb) TO authenticated, service_role;

-- ============ overview ============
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
    'total_events', (SELECT count(*) FROM public.events)
  ) INTO extra;
  RETURN base || extra;
END $$;

REVOKE ALL ON FUNCTION public.admin_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_overview() TO authenticated, service_role;

-- ============ users list ============
CREATE OR REPLACE FUNCTION public.admin_list_users(
  _search text DEFAULT NULL,
  _plan text DEFAULT NULL,
  _status text DEFAULT NULL,
  _sort text DEFAULT 'created_desc',
  _limit int DEFAULT 25,
  _offset int DEFAULT 0
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE rows jsonb; total bigint; lim int := least(greatest(coalesce(_limit,25),1),100);
BEGIN
  PERFORM public.assert_admin();

  WITH base AS (
    SELECT p.id, p.display_name, u.email::text AS email, p.created_at,
           u.last_sign_in_at,
           COALESCE(s.plan,'free'::public.app_plan) AS plan,
           COALESCE(s.status,'active'::public.subscription_status) AS status,
           s.billing_cycle, s.current_period_end, s.cancel_at_period_end,
           (SELECT max(created_at) FROM public.activity_logs a WHERE a.user_id = p.id) AS last_activity,
           EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role = 'admin') AS is_admin
      FROM public.profiles p
      JOIN auth.users u ON u.id = p.id
      LEFT JOIN public.subscriptions s ON s.user_id = p.id
  ), filtered AS (
    SELECT * FROM base
     WHERE (_search IS NULL OR _search = '' OR email ILIKE '%'||_search||'%' OR COALESCE(display_name,'') ILIKE '%'||_search||'%')
       AND (_plan IS NULL OR _plan = '' OR plan::text = _plan)
       AND (_status IS NULL OR _status = '' OR status::text = _status)
  )
  SELECT count(*) INTO total FROM filtered;

  WITH base AS (
    SELECT p.id, p.display_name, u.email::text AS email, p.created_at,
           u.last_sign_in_at,
           COALESCE(s.plan,'free'::public.app_plan) AS plan,
           COALESCE(s.status,'active'::public.subscription_status) AS status,
           s.billing_cycle, s.current_period_end, s.cancel_at_period_end,
           (SELECT max(created_at) FROM public.activity_logs a WHERE a.user_id = p.id) AS last_activity,
           EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role = 'admin') AS is_admin
      FROM public.profiles p
      JOIN auth.users u ON u.id = p.id
      LEFT JOIN public.subscriptions s ON s.user_id = p.id
  ), filtered AS (
    SELECT * FROM base
     WHERE (_search IS NULL OR _search = '' OR email ILIKE '%'||_search||'%' OR COALESCE(display_name,'') ILIKE '%'||_search||'%')
       AND (_plan IS NULL OR _plan = '' OR plan::text = _plan)
       AND (_status IS NULL OR _status = '' OR status::text = _status)
  )
  SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY
      CASE WHEN _sort = 'created_asc' THEN x.created_at END ASC,
      CASE WHEN _sort = 'created_desc' THEN x.created_at END DESC,
      CASE WHEN _sort = 'email_asc' THEN x.email END ASC,
      CASE WHEN _sort = 'activity_desc' THEN x.last_activity END DESC NULLS LAST
    ), '[]'::jsonb)
    INTO rows
  FROM (SELECT * FROM filtered
         ORDER BY
           CASE WHEN _sort = 'created_asc' THEN created_at END ASC,
           CASE WHEN _sort = 'email_asc' THEN email END ASC,
           CASE WHEN _sort = 'activity_desc' THEN last_activity END DESC NULLS LAST,
           CASE WHEN _sort = 'created_desc' THEN created_at END DESC,
           created_at DESC
         LIMIT lim OFFSET greatest(coalesce(_offset,0),0)) x;

  RETURN jsonb_build_object('rows', rows, 'total', total);
END $$;

REVOKE ALL ON FUNCTION public.admin_list_users(text, text, text, text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_users(text, text, text, text, int, int) TO authenticated, service_role;

-- ============ user detail ============
CREATE OR REPLACE FUNCTION public.admin_user_detail(_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  PERFORM public.assert_admin();

  SELECT jsonb_build_object(
    'profile', (SELECT jsonb_build_object(
        'id', p.id, 'display_name', p.display_name, 'email', u.email::text,
        'created_at', p.created_at, 'last_sign_in_at', u.last_sign_in_at,
        'email_confirmed_at', u.email_confirmed_at, 'banned_until', u.banned_until,
        'is_admin', EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.id AND r.role = 'admin'),
        'last_activity', (SELECT max(created_at) FROM public.activity_logs a WHERE a.user_id = p.id))
      FROM public.profiles p JOIN auth.users u ON u.id = p.id WHERE p.id = _user_id),
    'subscription', (SELECT to_jsonb(s) - 'provider_customer_id' FROM public.subscriptions s WHERE s.user_id = _user_id),
    'transactions', (SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.occurred_at DESC), '[]'::jsonb)
        FROM (SELECT id, amount_cents, currency, status, plan, billing_cycle, provider,
                     description, invoice_url, failure_reason, occurred_at
                FROM public.billing_transactions WHERE user_id = _user_id
               ORDER BY occurred_at DESC LIMIT 100) t),
    'history', (SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.created_at DESC), '[]'::jsonb)
        FROM (SELECT id, event_type, from_plan, to_plan, provider, metadata, created_at
                FROM public.subscription_events WHERE user_id = _user_id
               ORDER BY created_at DESC LIMIT 100) e),
    'usage', jsonb_build_object(
        'agendas', (SELECT count(*) FROM public.agendas WHERE user_id = _user_id),
        'events', (SELECT count(*) FROM public.events WHERE user_id = _user_id),
        'events_this_month', (SELECT count(*) FROM public.events
            WHERE user_id = _user_id AND date >= date_trunc('month', now())::date),
        'notifications', (SELECT count(*) FROM public.notifications WHERE user_id = _user_id),
        'activity', (SELECT count(*) FROM public.activity_logs WHERE user_id = _user_id)),
    'agendas', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'color', a.color)), '[]'::jsonb)
        FROM public.agendas a WHERE a.user_id = _user_id),
    'roles', (SELECT COALESCE(jsonb_agg(r.role), '[]'::jsonb) FROM public.user_roles r WHERE r.user_id = _user_id)
  ) INTO result;

  RETURN result;
END $$;

REVOKE ALL ON FUNCTION public.admin_user_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_user_detail(uuid) TO authenticated, service_role;

-- ============ subscriptions list ============
CREATE OR REPLACE FUNCTION public.admin_list_subscriptions(
  _search text DEFAULT NULL, _plan text DEFAULT NULL, _status text DEFAULT NULL,
  _limit int DEFAULT 25, _offset int DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE rows jsonb; total bigint; lim int := least(greatest(coalesce(_limit,25),1),100);
BEGIN
  PERFORM public.assert_admin();

  CREATE TEMP TABLE IF NOT EXISTS _noop(x int);

  WITH base AS (
    SELECT s.id, s.user_id, u.email::text AS email, p.display_name, s.plan, s.status,
           s.billing_cycle, s.provider, s.provider_subscription_id,
           s.started_at, s.current_period_end, s.cancel_at_period_end,
           s.trial_end, s.canceled_at, s.created_at
      FROM public.subscriptions s
      JOIN auth.users u ON u.id = s.user_id
      LEFT JOIN public.profiles p ON p.id = s.user_id
     WHERE (_plan IS NULL OR _plan = '' OR s.plan::text = _plan)
       AND (_status IS NULL OR _status = '' OR s.status::text = _status)
       AND (_search IS NULL OR _search = '' OR u.email::text ILIKE '%'||_search||'%' OR COALESCE(p.display_name,'') ILIKE '%'||_search||'%')
  )
  SELECT count(*) FROM base INTO total;

  WITH base AS (
    SELECT s.id, s.user_id, u.email::text AS email, p.display_name, s.plan, s.status,
           s.billing_cycle, s.provider, s.provider_subscription_id,
           s.started_at, s.current_period_end, s.cancel_at_period_end,
           s.trial_end, s.canceled_at, s.created_at
      FROM public.subscriptions s
      JOIN auth.users u ON u.id = s.user_id
      LEFT JOIN public.profiles p ON p.id = s.user_id
     WHERE (_plan IS NULL OR _plan = '' OR s.plan::text = _plan)
       AND (_status IS NULL OR _status = '' OR s.status::text = _status)
       AND (_search IS NULL OR _search = '' OR u.email::text ILIKE '%'||_search||'%' OR COALESCE(p.display_name,'') ILIKE '%'||_search||'%')
     ORDER BY s.created_at DESC
     LIMIT lim OFFSET greatest(coalesce(_offset,0),0)
  )
  SELECT COALESCE(jsonb_agg(to_jsonb(base)), '[]'::jsonb) FROM base INTO rows;

  RETURN jsonb_build_object('rows', rows, 'total', total);
END $$;

REVOKE ALL ON FUNCTION public.admin_list_subscriptions(text, text, text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_subscriptions(text, text, text, int, int) TO authenticated, service_role;

-- ============ payments list ============
CREATE OR REPLACE FUNCTION public.admin_list_payments(
  _search text DEFAULT NULL, _status text DEFAULT NULL, _plan text DEFAULT NULL,
  _provider text DEFAULT NULL, _from date DEFAULT NULL, _to date DEFAULT NULL,
  _limit int DEFAULT 25, _offset int DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE rows jsonb; total bigint; sum_cents bigint; lim int := least(greatest(coalesce(_limit,25),1),100);
BEGIN
  PERFORM public.assert_admin();

  WITH base AS (
    SELECT t.id, t.user_id, u.email::text AS email, p.display_name, t.amount_cents, t.currency,
           t.status, t.plan, t.billing_cycle, t.provider, t.description, t.invoice_url,
           t.provider_invoice_id, t.failure_reason, t.occurred_at
      FROM public.billing_transactions t
      JOIN auth.users u ON u.id = t.user_id
      LEFT JOIN public.profiles p ON p.id = t.user_id
     WHERE (_status IS NULL OR _status = '' OR t.status = _status)
       AND (_plan IS NULL OR _plan = '' OR t.plan::text = _plan)
       AND (_provider IS NULL OR _provider = '' OR t.provider = _provider)
       AND (_from IS NULL OR t.occurred_at >= _from)
       AND (_to IS NULL OR t.occurred_at < (_to + 1))
       AND (_search IS NULL OR _search = '' OR u.email::text ILIKE '%'||_search||'%' OR COALESCE(t.description,'') ILIKE '%'||_search||'%')
  )
  SELECT count(*), COALESCE(sum(amount_cents) FILTER (WHERE status = 'succeeded'),0) FROM base INTO total, sum_cents;

  WITH base AS (
    SELECT t.id, t.user_id, u.email::text AS email, p.display_name, t.amount_cents, t.currency,
           t.status, t.plan, t.billing_cycle, t.provider, t.description, t.invoice_url,
           t.provider_invoice_id, t.failure_reason, t.occurred_at
      FROM public.billing_transactions t
      JOIN auth.users u ON u.id = t.user_id
      LEFT JOIN public.profiles p ON p.id = t.user_id
     WHERE (_status IS NULL OR _status = '' OR t.status = _status)
       AND (_plan IS NULL OR _plan = '' OR t.plan::text = _plan)
       AND (_provider IS NULL OR _provider = '' OR t.provider = _provider)
       AND (_from IS NULL OR t.occurred_at >= _from)
       AND (_to IS NULL OR t.occurred_at < (_to + 1))
       AND (_search IS NULL OR _search = '' OR u.email::text ILIKE '%'||_search||'%' OR COALESCE(t.description,'') ILIKE '%'||_search||'%')
     ORDER BY t.occurred_at DESC
     LIMIT lim OFFSET greatest(coalesce(_offset,0),0)
  )
  SELECT COALESCE(jsonb_agg(to_jsonb(base)), '[]'::jsonb) FROM base INTO rows;

  RETURN jsonb_build_object('rows', rows, 'total', total, 'succeeded_cents', sum_cents);
END $$;

REVOKE ALL ON FUNCTION public.admin_list_payments(text, text, text, text, date, date, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_payments(text, text, text, text, date, date, int, int) TO authenticated, service_role;

-- ============ business accounts ============
CREATE OR REPLACE FUNCTION public.admin_list_business_accounts(_search text DEFAULT NULL, _limit int DEFAULT 25, _offset int DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE rows jsonb; total bigint; lim int := least(greatest(coalesce(_limit,25),1),100);
BEGIN
  PERFORM public.assert_admin();

  WITH base AS (
    SELECT s.id, s.user_id, u.email::text AS email, p.display_name, s.plan, s.status,
           s.seats, s.billing_cycle, s.provider, s.started_at, s.current_period_end,
           s.cancel_at_period_end, s.created_at,
           (SELECT count(*) FROM public.agendas a WHERE a.user_id = s.user_id) AS agendas
      FROM public.subscriptions s
      JOIN auth.users u ON u.id = s.user_id
      LEFT JOIN public.profiles p ON p.id = s.user_id
     WHERE s.plan = 'business'
       AND (_search IS NULL OR _search = '' OR u.email::text ILIKE '%'||_search||'%' OR COALESCE(p.display_name,'') ILIKE '%'||_search||'%')
  )
  SELECT count(*) FROM base INTO total;

  WITH base AS (
    SELECT s.id, s.user_id, u.email::text AS email, p.display_name, s.plan, s.status,
           s.seats, s.billing_cycle, s.provider, s.started_at, s.current_period_end,
           s.cancel_at_period_end, s.created_at,
           (SELECT count(*) FROM public.agendas a WHERE a.user_id = s.user_id) AS agendas
      FROM public.subscriptions s
      JOIN auth.users u ON u.id = s.user_id
      LEFT JOIN public.profiles p ON p.id = s.user_id
     WHERE s.plan = 'business'
       AND (_search IS NULL OR _search = '' OR u.email::text ILIKE '%'||_search||'%' OR COALESCE(p.display_name,'') ILIKE '%'||_search||'%')
     ORDER BY s.created_at DESC
     LIMIT lim OFFSET greatest(coalesce(_offset,0),0)
  )
  SELECT COALESCE(jsonb_agg(to_jsonb(base)), '[]'::jsonb) FROM base INTO rows;

  RETURN jsonb_build_object('rows', rows, 'total', total);
END $$;

REVOKE ALL ON FUNCTION public.admin_list_business_accounts(text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_business_accounts(text, int, int) TO authenticated, service_role;

-- ============ system activity ============
CREATE OR REPLACE FUNCTION public.admin_system_activity(_source text DEFAULT NULL, _limit int DEFAULT 50, _offset int DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE rows jsonb; total bigint; lim int := least(greatest(coalesce(_limit,50),1),100);
BEGIN
  PERFORM public.assert_admin();

  WITH unioned AS (
    SELECT e.id, 'subscription'::text AS source, e.event_type AS event, e.user_id,
           u.email::text AS email, 'ok'::text AS status,
           COALESCE(e.from_plan::text,'') || CASE WHEN e.to_plan IS NOT NULL THEN ' → '||e.to_plan::text ELSE '' END AS detail,
           e.created_at
      FROM public.subscription_events e LEFT JOIN auth.users u ON u.id = e.user_id
    UNION ALL
    SELECT t.id, 'payment', 'payment_'||t.status, t.user_id, u.email::text, t.status,
           (t.amount_cents/100.0)::text || ' ' || t.currency, t.occurred_at
      FROM public.billing_transactions t LEFT JOIN auth.users u ON u.id = t.user_id
    UNION ALL
    SELECT w.id, 'webhook', w.event_type, NULL::uuid, NULL::text, w.status,
           COALESCE(w.error, w.provider), w.created_at
      FROM public.billing_webhook_events w
    UNION ALL
    SELECT l.id, 'admin', l.action, l.admin_id, u.email::text, 'ok',
           COALESCE(l.target_type,''), l.created_at
      FROM public.admin_audit_logs l LEFT JOIN auth.users u ON u.id = l.admin_id
  ), filtered AS (
    SELECT * FROM unioned WHERE (_source IS NULL OR _source = '' OR source = _source)
  )
  SELECT count(*) FROM filtered INTO total;

  WITH unioned AS (
    SELECT e.id, 'subscription'::text AS source, e.event_type AS event, e.user_id,
           u.email::text AS email, 'ok'::text AS status,
           COALESCE(e.from_plan::text,'') || CASE WHEN e.to_plan IS NOT NULL THEN ' → '||e.to_plan::text ELSE '' END AS detail,
           e.created_at
      FROM public.subscription_events e LEFT JOIN auth.users u ON u.id = e.user_id
    UNION ALL
    SELECT t.id, 'payment', 'payment_'||t.status, t.user_id, u.email::text, t.status,
           (t.amount_cents/100.0)::text || ' ' || t.currency, t.occurred_at
      FROM public.billing_transactions t LEFT JOIN auth.users u ON u.id = t.user_id
    UNION ALL
    SELECT w.id, 'webhook', w.event_type, NULL::uuid, NULL::text, w.status,
           COALESCE(w.error, w.provider), w.created_at
      FROM public.billing_webhook_events w
    UNION ALL
    SELECT l.id, 'admin', l.action, l.admin_id, u.email::text, 'ok',
           COALESCE(l.target_type,''), l.created_at
      FROM public.admin_audit_logs l LEFT JOIN auth.users u ON u.id = l.admin_id
  ), filtered AS (
    SELECT * FROM unioned WHERE (_source IS NULL OR _source = '' OR source = _source)
     ORDER BY created_at DESC LIMIT lim OFFSET greatest(coalesce(_offset,0),0)
  )
  SELECT COALESCE(jsonb_agg(to_jsonb(filtered)), '[]'::jsonb) FROM filtered INTO rows;

  RETURN jsonb_build_object('rows', rows, 'total', total);
END $$;

REVOKE ALL ON FUNCTION public.admin_system_activity(text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_system_activity(text, int, int) TO authenticated, service_role;

-- ============ revenue analytics ============
CREATE OR REPLACE FUNCTION public.admin_revenue_analytics(_months int DEFAULT 12)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb; m int := least(greatest(coalesce(_months,12),1),36);
BEGIN
  PERFORM public.assert_admin();

  SELECT jsonb_build_object(
    'revenue_series', (
      SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.month), '[]'::jsonb) FROM (
        SELECT to_char(d.month, 'YYYY-MM') AS month,
               COALESCE((SELECT sum(t.amount_cents) FROM public.billing_transactions t
                  WHERE t.status='succeeded' AND t.occurred_at >= d.month
                    AND t.occurred_at < d.month + interval '1 month'),0) AS revenue_cents,
               COALESCE((SELECT count(*) FROM public.billing_transactions t
                  WHERE t.status='failed' AND t.occurred_at >= d.month
                    AND t.occurred_at < d.month + interval '1 month'),0) AS failed,
               COALESCE((SELECT count(*) FROM public.subscription_events e
                  WHERE e.event_type IN ('created','trial_started','upgraded') AND e.created_at >= d.month
                    AND e.created_at < d.month + interval '1 month'),0) AS new_subs,
               COALESCE((SELECT count(*) FROM public.subscription_events e
                  WHERE e.event_type IN ('canceled','cancellation_scheduled','downgraded') AND e.created_at >= d.month
                    AND e.created_at < d.month + interval '1 month'),0) AS cancellations
          FROM generate_series(date_trunc('month', now()) - ((m-1)||' months')::interval,
                               date_trunc('month', now()), interval '1 month') AS d(month)
      ) x),
    'revenue_by_plan', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('plan', COALESCE(plan::text,'unknown'), 'cents', cents)), '[]'::jsonb)
      FROM (SELECT plan, sum(amount_cents) AS cents FROM public.billing_transactions
             WHERE status='succeeded' GROUP BY plan) y),
    'revenue_by_cycle', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('cycle', COALESCE(billing_cycle::text,'unknown'), 'cents', cents)), '[]'::jsonb)
      FROM (SELECT billing_cycle, sum(amount_cents) AS cents FROM public.billing_transactions
             WHERE status='succeeded' GROUP BY billing_cycle) z),
    'subs_by_plan', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('plan', plan::text, 'count', c)), '[]'::jsonb)
      FROM (SELECT plan, count(*) AS c FROM public.subscriptions
             WHERE status IN ('active','trialing','past_due') GROUP BY plan) w),
    'total_revenue_cents', (SELECT COALESCE(sum(amount_cents),0) FROM public.billing_transactions WHERE status='succeeded'),
    'month_revenue_cents', (SELECT COALESCE(sum(amount_cents),0) FROM public.billing_transactions
        WHERE status='succeeded' AND occurred_at >= date_trunc('month', now())),
    'year_revenue_cents', (SELECT COALESCE(sum(amount_cents),0) FROM public.billing_transactions
        WHERE status='succeeded' AND occurred_at >= date_trunc('year', now())),
    'failed_payments', (SELECT count(*) FROM public.billing_transactions WHERE status='failed'),
    'transactions_count', (SELECT count(*) FROM public.billing_transactions WHERE status='succeeded')
  ) INTO result;

  RETURN result;
END $$;

REVOKE ALL ON FUNCTION public.admin_revenue_analytics(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_revenue_analytics(int) TO authenticated, service_role;