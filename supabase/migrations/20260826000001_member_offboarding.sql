-- =============================================================================
-- OmniAgenda — Équipe / onglet Membres : un départ doit être un vrai départ
--
-- CE QUI NE VA PAS AUJOURD'HUI
-- removeMember() (organizations.functions.ts:234-239) supprime la ligne
-- organization_members, et rien d'autre. Trois accès survivent au retrait :
--
--   1. Les événements assignés. La politique « agenda access read org events »
--      (20260816193838:121-128) commence par `assigned_to = auth.uid() OR ...`.
--      Une personne retirée continue donc de LIRE chaque tâche qui lui restait
--      assignée. Et « assignees update their assigned entries » (:161-165) lui
--      permet même de continuer à les MODIFIER. Fuite de données active sur le
--      chemin d'offboarding.
--
--   2. Les droits par agenda. has_agenda_perm (20260816193838:48-59) lit
--      agenda_permissions.user_id SANS vérifier l'appartenance à l'organisation.
--      Les grants restent donc valables après le départ.
--
--   3. Les lignes team_members liées par e-mail plutôt que par user_id ne sont
--      pas couvertes par le CASCADE sur member_id.
--
-- Fait notable : removeTeamMember() nettoie bien les grants
-- (teams.functions.ts:257-265). C'est removeMember() — celui que les admins
-- utilisent réellement depuis l'onglet Membres — qui ne le fait pas.
--
-- CE QUE FAIT CETTE MIGRATION
-- Un seul point d'entrée, remove_org_member(), qui retire l'accès de façon
-- complète et atomique. Le travail est fait EN BASE et non en TypeScript
-- parce que l'écran écrit directement via supabase-js : un nettoyage côté
-- application serait contournable, et surtout il pourrait échouer à moitié.
--
-- CE QU'ON NE DÉTRUIT PAS
-- Les événements assignés ne sont pas supprimés : ce sont des données de
-- l'organisation, pas de la personne. On les désassigne. Le travail reste
-- visible pour l'équipe, l'accès de la personne partie disparaît.
-- =============================================================================


-- 1. Retrait complet -----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.remove_org_member(
  _org uuid, _member_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m              record;
  v_owner        uuid;
  v_unassigned   integer := 0;
  v_grants       integer := 0;
  v_teams        integer := 0;
BEGIN
  IF NOT public.has_org_min_role(_org, auth.uid(), 'admin')
     AND NOT public.is_platform_owner(auth.uid()) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT * INTO m
    FROM public.organization_members
   WHERE id = _member_id AND organization_id = _org;

  IF m IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND');
  END IF;

  SELECT o.owner_id INTO v_owner FROM public.organizations o WHERE o.id = _org;

  -- Le propriétaire ne peut pas être retiré : l'organisation, la facturation et
  -- la résolution du plan reposent toutes sur organizations.owner_id. Le retirer
  -- laisserait une organisation sans propriétaire et sans abonnement lisible.
  IF m.user_id IS NOT NULL AND m.user_id = v_owner THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'CANNOT_REMOVE_OWNER');
  END IF;
  IF m.role = 'owner' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'CANNOT_REMOVE_OWNER');
  END IF;

  -- Un admin ne peut pas se retirer lui-même par ce chemin : ce serait un
  -- « quitter l'organisation » déguisé, sans confirmation adaptée.
  IF m.user_id IS NOT NULL AND m.user_id = auth.uid() THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'CANNOT_REMOVE_SELF');
  END IF;

  IF m.user_id IS NOT NULL THEN
    -- (1) Désassigner. Sans cela la personne garde lecture ET écriture sur ces
    --     événements via les politiques basées sur assigned_to.
    UPDATE public.events
       SET assigned_to = NULL,
           assigned_by = NULL,
           assigned_at = NULL
     WHERE organization_id = _org
       AND assigned_to = m.user_id;
    GET DIAGNOSTICS v_unassigned = ROW_COUNT;

    -- (2) Révoquer les droits par agenda, sur les agendas de CETTE organisation
    --     uniquement — la personne peut légitimement être membre d'une autre.
    DELETE FROM public.agenda_permissions p
     USING public.agendas a
     WHERE p.agenda_id = a.id
       AND a.organization_id = _org
       AND p.user_id = m.user_id;
    GET DIAGNOSTICS v_grants = ROW_COUNT;

    -- (3) Sortir des équipes de cette organisation.
    DELETE FROM public.team_members tm
     USING public.teams t
     WHERE tm.team_id = t.id
       AND t.organization_id = _org
       AND tm.user_id = m.user_id;
    GET DIAGNOSTICS v_teams = ROW_COUNT;
  END IF;

  -- Les invitations en attente sont aussi rattachées par e-mail.
  IF m.email IS NOT NULL THEN
    DELETE FROM public.agenda_permissions p
     USING public.agendas a
     WHERE p.agenda_id = a.id
       AND a.organization_id = _org
       AND lower(p.email) = lower(m.email);

    DELETE FROM public.team_members tm
     USING public.teams t
     WHERE tm.team_id = t.id
       AND t.organization_id = _org
       AND lower(tm.email) = lower(m.email);
  END IF;

  DELETE FROM public.organization_members WHERE id = _member_id;

  INSERT INTO public.organization_activity_logs
    (organization_id, actor_id, action, target_type, target_id, metadata)
  VALUES (_org, auth.uid(), 'member_removed', 'member', _member_id,
          jsonb_build_object(
            'email',            m.email,
            'role',             m.role,
            'events_unassigned', v_unassigned,
            'grants_revoked',    v_grants,
            'teams_left',        v_teams));

  RETURN jsonb_build_object(
    'ok',                true,
    'events_unassigned', v_unassigned,
    'grants_revoked',    v_grants,
    'teams_left',        v_teams);
END $$;


-- 2. Aperçu avant retrait ------------------------------------------------------
-- Alimente la boîte de confirmation : « Retirer Bob ? 4 tâches seront
-- désassignées, 2 accès révoqués. » Une confirmation qui ne dit pas ce qui va
-- être détruit n'est qu'un clic de plus.

CREATE OR REPLACE FUNCTION public.preview_member_removal(
  _org uuid, _member_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m       record;
  v_owner uuid;
BEGIN
  IF NOT public.has_org_min_role(_org, auth.uid(), 'admin')
     AND NOT public.is_platform_owner(auth.uid()) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT * INTO m FROM public.organization_members
   WHERE id = _member_id AND organization_id = _org;
  IF m IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT o.owner_id INTO v_owner FROM public.organizations o WHERE o.id = _org;

  RETURN jsonb_build_object(
    'found',        true,
    'email',        m.email,
    'role',         m.role,
    'status',       m.status,
    'is_owner',     (m.user_id IS NOT NULL AND m.user_id = v_owner) OR m.role = 'owner',
    'is_self',      m.user_id IS NOT NULL AND m.user_id = auth.uid(),
    'is_pending',   m.user_id IS NULL,
    'assigned_events', COALESCE((
      SELECT count(*) FROM public.events e
       WHERE e.organization_id = _org AND e.assigned_to = m.user_id), 0),
    'agenda_grants', COALESCE((
      SELECT count(*) FROM public.agenda_permissions p
       JOIN public.agendas a ON a.id = p.agenda_id
       WHERE a.organization_id = _org
         AND (p.user_id = m.user_id
              OR (m.email IS NOT NULL AND lower(p.email) = lower(m.email)))), 0),
    'teams', COALESCE((
      SELECT count(*) FROM public.team_members tm
       JOIN public.teams t ON t.id = tm.team_id
       WHERE t.organization_id = _org
         AND (tm.user_id = m.user_id
              OR (m.email IS NOT NULL AND lower(tm.email) = lower(m.email)))), 0)
  );
END $$;


-- 3. Empêcher un grant de survivre au départ (défense en profondeur) -----------
-- has_agenda_perm lit agenda_permissions sans exiger l'appartenance à
-- l'organisation. remove_org_member() nettoie désormais, mais un grant créé par
-- un autre chemin — ou une ligne oubliée en base — resterait exploitable.
-- Ce garde-fou rend l'appartenance obligatoire pour tout agenda d'organisation.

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
               AND public.has_org_min_role(a.organization_id, _user, 'manager'))
           OR (a.organization_id IS NOT NULL
               -- Un grant ne vaut que tant que la personne est membre active.
               AND public.is_org_member(a.organization_id, _user)
               AND EXISTS (
                 SELECT 1 FROM public.agenda_permissions p
                  WHERE p.agenda_id = _agenda AND p.user_id = _user
                    AND public.perm_satisfied(p.permissions, _perm)))
         ))
  END
$$;


-- 4. Un non-membre ne lit plus « ses » événements assignés ---------------------
-- La politique commençait par `assigned_to = auth.uid() OR ...`, sans condition
-- d'appartenance. remove_org_member() désassigne désormais, mais la politique
-- elle-même doit cesser d'être une porte ouverte : sinon toute future
-- assignation oubliée rouvre la même fuite.

DROP POLICY IF EXISTS "agenda access read org events" ON public.events;
CREATE POLICY "agenda access read org events"
ON public.events FOR SELECT
TO authenticated
USING (
  (assigned_to = auth.uid()
   AND organization_id IS NOT NULL
   AND public.is_org_member(organization_id, auth.uid()))
  OR (organization_id IS NOT NULL
      AND public.has_event_perm(agenda_id, user_id, assigned_to, type, auth.uid(), 'view'))
);

REVOKE ALL ON FUNCTION public.remove_org_member(uuid, uuid)      FROM PUBLIC;
REVOKE ALL ON FUNCTION public.preview_member_removal(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remove_org_member(uuid, uuid)      TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.preview_member_removal(uuid, uuid) TO authenticated, service_role;

SELECT public.assert_rls_everywhere();

NOTIFY pgrst, 'reload schema';
