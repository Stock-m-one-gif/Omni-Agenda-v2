REVOKE ALL ON FUNCTION public.billing_metrics() FROM anon;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM anon;
REVOKE ALL ON FUNCTION public.current_plan(uuid) FROM anon;
DO $$ BEGIN
  EXECUTE 'REVOKE ALL ON FUNCTION public.start_pro_trial() FROM anon';
EXCEPTION WHEN undefined_function THEN NULL; END $$;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_plan(uuid) TO authenticated, service_role;