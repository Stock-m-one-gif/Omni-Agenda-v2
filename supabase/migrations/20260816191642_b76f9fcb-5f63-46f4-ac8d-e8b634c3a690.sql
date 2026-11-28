
-- 1. TEAMS ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.teams TO authenticated;
GRANT ALL ON public.teams TO service_role;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org members read teams" ON public.teams FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));
CREATE POLICY "org admins manage teams" ON public.teams FOR ALL TO authenticated
  USING (public.has_org_min_role(organization_id, auth.uid(), 'admin'))
  WITH CHECK (public.has_org_min_role(organization_id, auth.uid(), 'admin'));
CREATE TRIGGER teams_updated_at BEFORE UPDATE ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. TEAM MEMBERS -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.team_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  member_id uuid REFERENCES public.organization_members(id) ON DELETE CASCADE,
  user_id uuid,
  email text,
  role text NOT NULL DEFAULT 'employee',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, member_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.team_members TO authenticated;
GRANT ALL ON public.team_members TO service_role;
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org members read team members" ON public.team_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_org_member(organization_id, auth.uid()));
CREATE POLICY "org admins manage team members" ON public.team_members FOR ALL TO authenticated
  USING (public.has_org_min_role(organization_id, auth.uid(), 'admin'))
  WITH CHECK (public.has_org_min_role(organization_id, auth.uid(), 'admin'));
CREATE TRIGGER team_members_updated_at BEFORE UPDATE ON public.team_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. AGENDA PERMISSIONS -----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agenda_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  agenda_id uuid NOT NULL REFERENCES public.agendas(id) ON DELETE CASCADE,
  user_id uuid,
  email text,
  team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  permissions text[] NOT NULL DEFAULT '{}',
  granted_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS agenda_permissions_agenda_user_key
  ON public.agenda_permissions (agenda_id, user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS agenda_permissions_agenda_email_key
  ON public.agenda_permissions (agenda_id, lower(email)) WHERE user_id IS NULL AND email IS NOT NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agenda_permissions TO authenticated;
GRANT ALL ON public.agenda_permissions TO service_role;
ALTER TABLE public.agenda_permissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read own agenda permissions" ON public.agenda_permissions FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_org_min_role(organization_id, auth.uid(), 'admin'));
CREATE POLICY "org admins manage agenda permissions" ON public.agenda_permissions FOR ALL TO authenticated
  USING (public.has_org_min_role(organization_id, auth.uid(), 'admin'))
  WITH CHECK (public.has_org_min_role(organization_id, auth.uid(), 'admin'));
CREATE TRIGGER agenda_permissions_updated_at BEFORE UPDATE ON public.agenda_permissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. AUTHORIZATION FUNCTIONS ------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_agenda_perm(_agenda uuid, _user uuid, _perm text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN _user IS NULL OR _agenda IS NULL THEN false
    WHEN public.is_platform_owner(_user) THEN true
    ELSE EXISTS (
      SELECT 1 FROM public.agendas a
       WHERE a.id = _agenda
         AND (
           (a.organization_id IS NULL AND a.user_id = _user)
           OR (a.organization_id IS NOT NULL
               AND public.has_org_min_role(a.organization_id, _user, 'admin'))
           OR EXISTS (
             SELECT 1 FROM public.agenda_permissions p
              WHERE p.agenda_id = _agenda AND p.user_id = _user
                AND _perm = ANY (p.permissions))
         ))
  END
$$;

CREATE OR REPLACE FUNCTION public.can_view_agenda(_agenda uuid, _user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_agenda_perm(_agenda, _user, 'agenda.view')
$$;

-- effective permission list for the current user on an agenda
CREATE OR REPLACE FUNCTION public.my_agenda_permissions(_agenda uuid)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN '{}'::text[]
    WHEN public.is_platform_owner(auth.uid()) THEN ARRAY['*']
    WHEN EXISTS (SELECT 1 FROM public.agendas a WHERE a.id = _agenda
                  AND (a.organization_id IS NULL AND a.user_id = auth.uid()
                       OR a.organization_id IS NOT NULL
                          AND public.has_org_min_role(a.organization_id, auth.uid(), 'admin')))
      THEN ARRAY['*']
    ELSE COALESCE((SELECT p.permissions FROM public.agenda_permissions p
                    WHERE p.agenda_id = _agenda AND p.user_id = auth.uid()), '{}'::text[])
  END
$$;

-- link pending invitations (by email) to a user once they sign up
CREATE OR REPLACE FUNCTION public.claim_org_invitations()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); mail text; n integer := 0;
BEGIN
  IF uid IS NULL THEN RETURN 0; END IF;
  SELECT lower(email) INTO mail FROM auth.users WHERE id = uid;
  IF mail IS NULL THEN RETURN 0; END IF;
  UPDATE public.organization_members
     SET user_id = uid, status = 'active', joined_at = COALESCE(joined_at, now())
   WHERE user_id IS NULL AND lower(email) = mail;
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE public.team_members tm SET user_id = uid
   WHERE tm.user_id IS NULL AND lower(tm.email) = mail;
  UPDATE public.agenda_permissions p SET user_id = uid
   WHERE p.user_id IS NULL AND lower(p.email) = mail;
  RETURN n;
END $$;

-- 5. PERMISSION-AWARE RLS FOR ORGANIZATION AGENDAS / EVENTS -----------------
DROP POLICY IF EXISTS "org members read shared agendas" ON public.agendas;
CREATE POLICY "agenda access read shared agendas" ON public.agendas FOR SELECT TO authenticated
  USING (organization_id IS NOT NULL AND public.can_view_agenda(id, auth.uid()));

DROP POLICY IF EXISTS "org managers update shared agendas" ON public.agendas;
CREATE POLICY "agenda editors update shared agendas" ON public.agendas FOR UPDATE TO authenticated
  USING (organization_id IS NOT NULL AND public.has_agenda_perm(id, auth.uid(), 'agenda.edit'))
  WITH CHECK (organization_id IS NOT NULL AND public.has_agenda_perm(id, auth.uid(), 'agenda.edit'));

DROP POLICY IF EXISTS "org managers delete shared agendas" ON public.agendas;
CREATE POLICY "agenda owners delete shared agendas" ON public.agendas FOR DELETE TO authenticated
  USING (organization_id IS NOT NULL AND public.has_agenda_perm(id, auth.uid(), 'agenda.delete'));

DROP POLICY IF EXISTS "org members read org events" ON public.events;
CREATE POLICY "agenda access read org events" ON public.events FOR SELECT TO authenticated
  USING (assigned_to = auth.uid()
         OR (organization_id IS NOT NULL AND public.has_agenda_perm(agenda_id, auth.uid(), 'events.view')));

DROP POLICY IF EXISTS "org managers create org events" ON public.events;
CREATE POLICY "agenda access create org events" ON public.events FOR INSERT TO authenticated
  WITH CHECK (organization_id IS NOT NULL AND user_id = auth.uid()
              AND public.has_agenda_perm(agenda_id, auth.uid(), 'events.create'));

DROP POLICY IF EXISTS "assignee or manager updates org events" ON public.events;
CREATE POLICY "agenda access update org events" ON public.events FOR UPDATE TO authenticated
  USING (assigned_to = auth.uid()
         OR (organization_id IS NOT NULL AND public.has_agenda_perm(agenda_id, auth.uid(), 'events.edit')))
  WITH CHECK (assigned_to = auth.uid()
         OR (organization_id IS NOT NULL AND public.has_agenda_perm(agenda_id, auth.uid(), 'events.edit')));

DROP POLICY IF EXISTS "org managers delete org events" ON public.events;
CREATE POLICY "agenda access delete org events" ON public.events FOR DELETE TO authenticated
  USING (organization_id IS NOT NULL AND public.has_agenda_perm(agenda_id, auth.uid(), 'events.delete'));
