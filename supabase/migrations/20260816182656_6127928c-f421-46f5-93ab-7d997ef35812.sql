CREATE UNIQUE INDEX IF NOT EXISTS platform_roles_single_owner_idx
ON public.platform_roles ((role))
WHERE role = 'platform_owner';

CREATE OR REPLACE FUNCTION public.assert_admin()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_owner(auth.uid()) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
END;
$$;

DROP POLICY IF EXISTS "business users create org" ON public.organizations;
CREATE POLICY "business users or platform owner create org"
ON public.organizations
FOR INSERT
TO authenticated
WITH CHECK (
  owner_id = auth.uid()
  AND (
    public.is_platform_owner(auth.uid())
    OR public.current_plan(auth.uid()) = 'business'::public.app_plan
  )
);