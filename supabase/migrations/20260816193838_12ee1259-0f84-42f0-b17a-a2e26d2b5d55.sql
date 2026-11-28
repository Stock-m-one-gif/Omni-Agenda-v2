-- 1. Permission resolution helpers ------------------------------------------

CREATE OR REPLACE FUNCTION public.perm_module_for_type(_type text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT CASE _type
    WHEN 'task' THEN 'tasks'
    WHEN 'reminder' THEN 'reminders'
    WHEN 'revenue' THEN 'revenue'
    WHEN 'expense' THEN 'expenses'
    WHEN 'purchase' THEN 'purchases'
    WHEN 'transfer' THEN 'transfers'
    ELSE 'events'
  END
$$;

-- '*' = full access, 'module.*' = whole module, 'x.action_all' implies 'x.action'
CREATE OR REPLACE FUNCTION public.perm_satisfied(_perms text[], _perm text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN _perms IS NULL OR _perm IS NULL THEN false
    WHEN '*' = ANY (_perms) THEN true
    WHEN _perm = ANY (_perms) THEN true
    WHEN (split_part(_perm, '.', 1) || '.*') = ANY (_perms) THEN true
    WHEN (_perm || '_all') = ANY (_perms) THEN true
    ELSE false
  END
$$;

-- 2. Agenda-level check now honours wildcards and scoped grants --------------

CREATE OR REPLACE FUNCTION public.has_agenda_perm(_agenda uuid, _user uuid, _perm text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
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
                AND public.perm_satisfied(p.permissions, _perm))
         ))
  END
$$;

-- 3. Row-level check for organization entries (own vs team scope) ------------

CREATE OR REPLACE FUNCTION public.has_event_perm(
  _agenda uuid, _owner uuid, _assigned uuid, _type text, _user uuid, _action text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  perms text[];
  module text := public.perm_module_for_type(_type);
  is_mine boolean := (_owner = _user OR _assigned = _user);
BEGIN
  IF _user IS NULL OR _agenda IS NULL THEN RETURN false; END IF;
  IF public.is_platform_owner(_user) THEN RETURN true; END IF;

  IF EXISTS (
    SELECT 1 FROM public.agendas a
     WHERE a.id = _agenda
       AND a.organization_id IS NOT NULL
       AND public.has_org_min_role(a.organization_id, _user, 'admin')
  ) THEN
    RETURN true;
  END IF;

  SELECT p.permissions INTO perms
    FROM public.agenda_permissions p
   WHERE p.agenda_id = _agenda AND p.user_id = _user
   LIMIT 1;

  IF perms IS NULL THEN RETURN false; END IF;

  -- team-wide grant
  IF public.perm_satisfied(perms, module || '.' || _action || '_all')
     OR public.perm_satisfied(perms, 'events.' || _action || '_all') THEN
    RETURN true;
  END IF;

  -- own-scope grant
  IF is_mine AND (
       public.perm_satisfied(perms, module || '.' || _action)
       OR public.perm_satisfied(perms, 'events.' || _action)
     ) THEN
    RETURN true;
  END IF;

  RETURN false;
END $$;

-- 4. Re-point the organization event policies at the scoped check ------------

DROP POLICY IF EXISTS "agenda access read org events" ON public.events;
DROP POLICY IF EXISTS "agenda access create org events" ON public.events;
DROP POLICY IF EXISTS "agenda access update org events" ON public.events;
DROP POLICY IF EXISTS "agenda access delete org events" ON public.events;

CREATE POLICY "agenda access read org events"
ON public.events FOR SELECT
TO authenticated
USING (
  assigned_to = auth.uid()
  OR (organization_id IS NOT NULL
      AND public.has_event_perm(agenda_id, user_id, assigned_to, type, auth.uid(), 'view'))
);

CREATE POLICY "agenda access create org events"
ON public.events FOR INSERT
TO authenticated
WITH CHECK (
  organization_id IS NOT NULL
  AND user_id = auth.uid()
  AND public.has_event_perm(agenda_id, user_id, assigned_to, type, auth.uid(), 'create')
);

CREATE POLICY "agenda access update org events"
ON public.events FOR UPDATE
TO authenticated
USING (
  organization_id IS NOT NULL
  AND public.has_event_perm(agenda_id, user_id, assigned_to, type, auth.uid(), 'edit')
)
WITH CHECK (
  organization_id IS NOT NULL
  AND public.has_event_perm(agenda_id, user_id, assigned_to, type, auth.uid(), 'edit')
);

CREATE POLICY "agenda access delete org events"
ON public.events FOR DELETE
TO authenticated
USING (
  organization_id IS NOT NULL
  AND public.has_event_perm(agenda_id, user_id, assigned_to, type, auth.uid(), 'delete')
);

-- 5. Assignees may always complete what is assigned to them ------------------

CREATE POLICY "assignees update their assigned entries"
ON public.events FOR UPDATE
TO authenticated
USING (assigned_to = auth.uid())
WITH CHECK (assigned_to = auth.uid());
