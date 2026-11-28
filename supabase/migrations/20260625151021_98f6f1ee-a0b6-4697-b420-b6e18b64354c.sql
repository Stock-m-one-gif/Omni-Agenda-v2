
ALTER FUNCTION public.event_type_category(text) SET search_path = public;
REVOKE EXECUTE ON FUNCTION public.log_event_activity() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.event_type_category(text) FROM PUBLIC, anon, authenticated;
