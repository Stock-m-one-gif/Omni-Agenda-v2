REVOKE ALL ON FUNCTION public.current_plan(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.start_pro_trial() FROM anon;
GRANT EXECUTE ON FUNCTION public.current_plan(uuid) TO authenticated;