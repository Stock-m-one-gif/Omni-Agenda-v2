-- Personal ("own") policies must not cover organization-scoped rows,
-- otherwise a plain member can create shared agendas/events for their org.
DROP POLICY IF EXISTS "own agendas" ON public.agendas;
CREATE POLICY "own personal agendas" ON public.agendas
  FOR ALL TO authenticated
  USING (auth.uid() = user_id AND organization_id IS NULL)
  WITH CHECK (auth.uid() = user_id AND organization_id IS NULL);

DROP POLICY IF EXISTS "own events" ON public.events;
CREATE POLICY "own personal events" ON public.events
  FOR ALL TO authenticated
  USING (auth.uid() = user_id AND organization_id IS NULL)
  WITH CHECK (auth.uid() = user_id AND organization_id IS NULL);

-- Managers/admins/owners keep full control of shared agendas.
DROP POLICY IF EXISTS "org managers delete shared agendas" ON public.agendas;
CREATE POLICY "org managers delete shared agendas" ON public.agendas
  FOR DELETE TO authenticated
  USING (organization_id IS NOT NULL AND public.has_org_min_role(organization_id, auth.uid(), 'manager'));
