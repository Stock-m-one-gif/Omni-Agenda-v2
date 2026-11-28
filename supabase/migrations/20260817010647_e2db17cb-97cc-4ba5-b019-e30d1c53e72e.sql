CREATE OR REPLACE FUNCTION public.share_existing_agenda(_agenda uuid, _org uuid)
RETURNS public.agendas
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE uid uuid := auth.uid(); a public.agendas;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  SELECT * INTO a FROM public.agendas WHERE id = _agenda FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AGENDA_NOT_FOUND'; END IF;
  IF a.user_id <> uid AND NOT public.is_platform_owner(uid) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  IF NOT (public.has_org_min_role(_org, uid, 'manager') OR public.is_platform_owner(uid)) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  IF a.organization_id IS NOT NULL THEN RAISE EXCEPTION 'AGENDA_ALREADY_SHARED'; END IF;

  UPDATE public.agendas
     SET organization_id = _org, is_shared = true
   WHERE id = _agenda
   RETURNING * INTO a;

  UPDATE public.events SET organization_id = _org WHERE agenda_id = _agenda;
  RETURN a;
END $$;

CREATE OR REPLACE FUNCTION public.unshare_agenda(_agenda uuid)
RETURNS public.agendas
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE uid uuid := auth.uid(); a public.agendas;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  SELECT * INTO a FROM public.agendas WHERE id = _agenda FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AGENDA_NOT_FOUND'; END IF;
  IF a.organization_id IS NULL THEN RETURN a; END IF;
  IF NOT (public.has_org_min_role(a.organization_id, uid, 'admin') OR public.is_platform_owner(uid)) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  UPDATE public.events SET organization_id = NULL WHERE agenda_id = _agenda;
  DELETE FROM public.agenda_permissions WHERE agenda_id = _agenda;
  UPDATE public.agendas SET organization_id = NULL, is_shared = false
   WHERE id = _agenda RETURNING * INTO a;
  RETURN a;
END $$;

REVOKE ALL ON FUNCTION public.share_existing_agenda(uuid, uuid) FROM public;
REVOKE ALL ON FUNCTION public.unshare_agenda(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.share_existing_agenda(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unshare_agenda(uuid) TO authenticated;