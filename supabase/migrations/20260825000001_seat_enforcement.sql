-- =============================================================================
-- OmniAgenda — Phase 1a : rendre la limite de sièges réelle
--
-- Deux fuites constatées en conditions réelles sur l'écran « Team & organization » :
--
--   1. Le même e-mail invité deux fois crée DEUX lignes `invited`. Aucune
--      contrainte n'empêche le doublon : les trois index existants sur
--      organization_members sont non uniques.
--
--   2. Un compte FREE — dont maxTeamMembers vaut 1 — peut inviter un nombre
--      illimité de personnes. L'écran affiche lui-même la contradiction :
--      « Billing: free · 1 active member(s) · seats 1 » juste au-dessus de
--      deux invitations en attente.
--
--      `maxTeamMembers` est déclaré dans src/lib/plans.ts (lignes 84, 124, 164)
--      et n'est lu par AUCUNE ligne de code. inviteMember
--      (organizations.functions.ts:160-201) vérifie le rôle de l'appelant,
--      puis insère — sans jamais compter.
--
-- Conséquence commerciale : BUSINESS est vendu 9,99 €/utilisateur/mois. Sans
-- ce garde-fou, un client paie une fois et invite 5 000 personnes. Le modèle
-- de prix par siège n'existe tout simplement pas dans le produit.
--
-- La règle est posée ICI, dans la base, et non dans le TypeScript : l'écran
-- d'équipe écrit directement via supabase-js, donc un contrôle côté serveur
-- applicatif serait contournable. C'est le même principe que les quotas
-- d'agendas et d'événements, qui sont déjà des triggers.
-- =============================================================================


-- 1. Un e-mail ne peut être invité qu'une fois par organisation ---------------
-- Nettoyage préalable : sans lui, la création de l'index échouerait sur une
-- base qui contient déjà des doublons (c'est le cas aujourd'hui).
-- On garde la plus ancienne invitation de chaque paire.

DELETE FROM public.organization_members a
 USING public.organization_members b
 WHERE a.organization_id = b.organization_id
   AND lower(a.email) = lower(b.email)
   AND a.user_id IS NULL
   AND b.user_id IS NULL
   AND a.created_at > b.created_at;

CREATE UNIQUE INDEX IF NOT EXISTS org_members_one_pending_invite_per_email
  ON public.organization_members (organization_id, lower(email))
  WHERE user_id IS NULL AND status <> 'removed';

COMMENT ON INDEX public.org_members_one_pending_invite_per_email IS
  'Une seule invitation en attente par e-mail et par organisation. '
  'Une invitation révoquée (status = removed) libère la place.';


-- 2. Combien de sièges le plan du propriétaire accorde-t-il ? -----------------
-- Les valeurs sont celles de src/lib/plans.ts. Elles vivent en double, ici et
-- en TypeScript, exactement comme plan_agenda_limit() qui existe déjà : la
-- base doit pouvoir trancher seule, sans faire confiance à l'appelant.
--
-- NULL signifie « illimité » et n'est utilisé par aucun plan aujourd'hui ;
-- la colonne est prévue pour un futur palier entreprise.

CREATE OR REPLACE FUNCTION public.plan_seat_limit(_plan text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE _plan
    WHEN 'business' THEN 25
    -- L'espace Équipe est réservé à BUSINESS (team_collaboration dans
    -- src/lib/plans.ts). FREE et PRO ne comptent donc que leur propre siège :
    -- le propriétaire lui-même, qui n'est de toute façon jamais bloqué.
    WHEN 'pro'      THEN 1
    ELSE 1                      -- free
  END
$$;


-- 3. Le garde-fou -------------------------------------------------------------
-- Compte les sièges OCCUPÉS : membres actifs + invitations en attente. Une
-- invitation réserve un siège, sinon on pourrait envoyer 100 invitations et
-- les voir toutes se transformer en membres.
--
-- Le propriétaire de l'organisation n'est jamais bloqué par sa propre limite :
-- il occupe un siège, mais on ne peut pas lui refuser d'exister.
--
-- SECURITY DEFINER est nécessaire : la fonction lit organization_members et
-- subscriptions à travers la RLS de l'appelant, qui ne voit pas forcément
-- l'abonnement du propriétaire de l'organisation.

CREATE OR REPLACE FUNCTION public.enforce_seat_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner   uuid;
  v_plan    text;
  v_limit   integer;
  v_used    integer;
BEGIN
  -- Ne s'applique qu'à l'ajout d'un siège : un membre qu'on retire, qu'on
  -- renomme ou dont on change le rôle ne consomme pas de siège supplémentaire.
  IF TG_OP = 'UPDATE'
     AND NOT (OLD.status = 'removed' AND NEW.status <> 'removed') THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'removed' THEN
    RETURN NEW;
  END IF;

  SELECT o.owner_id INTO v_owner
    FROM public.organizations o
   WHERE o.id = NEW.organization_id;

  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'ORGANIZATION_NOT_FOUND' USING ERRCODE = 'foreign_key_violation';
  END IF;

  -- Le propriétaire de l'ORGANISATION passe toujours : il occupe un siège,
  -- mais on ne peut pas lui refuser d'exister dans sa propre organisation.
  IF NEW.user_id IS NOT NULL AND NEW.user_id = v_owner THEN
    RETURN NEW;
  END IF;

  -- Le PLATFORM OWNER — l'exploitant du SaaS, pas un client — n'est soumis à
  -- aucune limite de plan. C'est la même règle que PLATFORM_OWNER_LIMITS dans
  -- src/lib/entitlements.ts:52, appliquée ici pour que la base et le code
  -- disent la même chose. Ne pas confondre avec le propriétaire d'une
  -- organisation, qui est un client normal et paie ses sièges.
  IF public.is_platform_owner(auth.uid()) OR public.is_platform_owner(v_owner) THEN
    RETURN NEW;
  END IF;

  -- ATTENTION : ne PAS utiliser current_plan() ici.
  -- current_plan() est auto-limitée à l'appelant :
  --   AND (auth.uid() IS NULL OR auth.uid() = _user_id OR is_platform_owner(auth.uid()))
  -- Quand un membre invite quelqu'un, auth.uid() est le MEMBRE, pas le
  -- propriétaire — la fonction renvoie alors 'free' pour une organisation
  -- BUSINESS, et le trigger bloque à tort une invitation légitime.
  -- Ce trigger est SECURITY DEFINER : il lit l'abonnement directement, avec la
  -- même logique de résolution que current_plan(), mais sans l'auto-limitation.
  SELECT COALESCE((
    SELECT CASE
      WHEN s.plan = 'free' THEN 'free'
      WHEN s.status = 'trialing' THEN
        CASE WHEN s.trial_end IS NOT NULL AND s.trial_end > now()
             THEN s.plan::text ELSE 'free' END
      WHEN s.status IN ('active','past_due') THEN s.plan::text
      WHEN s.status = 'canceled'
        AND s.current_period_end IS NOT NULL
        AND s.current_period_end > now() THEN s.plan::text
      ELSE 'free'
    END
    FROM public.subscriptions s
    WHERE s.user_id = v_owner
  ), 'free') INTO v_plan;

  v_limit := public.plan_seat_limit(v_plan);

  IF v_limit IS NULL THEN
    RETURN NEW;                                   -- illimité
  END IF;

  SELECT count(*) INTO v_used
    FROM public.organization_members m
   WHERE m.organization_id = NEW.organization_id
     AND m.status <> 'removed'
     AND (TG_OP = 'INSERT' OR m.id <> NEW.id);

  IF v_used >= v_limit THEN
    RAISE EXCEPTION
      'PLAN_LIMIT_SEATS: % sièges sur % utilisés. Passez à un plan supérieur pour inviter davantage.',
      v_used, v_limit
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS org_members_seat_limit ON public.organization_members;
CREATE TRIGGER org_members_seat_limit
  BEFORE INSERT OR UPDATE OF status ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION public.enforce_seat_limit();


-- 4. Lecture des sièges pour l'interface --------------------------------------
-- Permet à l'écran d'équipe d'afficher « 1 / 1 siège utilisé » et de désactiver
-- le bouton d'invitation AVANT que l'utilisateur ne se heurte au mur. Le mur
-- reste la vérité ; ceci n'est que la courtoisie.

CREATE OR REPLACE FUNCTION public.org_seat_usage(_org uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
  v_plan  text;
  v_limit integer;
  v_used  integer;
  v_op    boolean := public.is_platform_owner(auth.uid());
BEGIN
  IF NOT public.is_org_member(_org, auth.uid()) AND NOT v_op THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT o.owner_id INTO v_owner FROM public.organizations o WHERE o.id = _org;

  SELECT count(*) INTO v_used
    FROM public.organization_members m
   WHERE m.organization_id = _org AND m.status <> 'removed';

  -- Le Platform Owner exploite le SaaS : aucune limite de plan ne le concerne.
  -- enforce_seat_limit() le laisse déjà passer ; sans ce miroir, l'écran lui
  -- affichait « 1 of 1 seat used — upgrade to invite more » et grisait le
  -- bouton, alors que l'invitation aurait fonctionné. La base et l'interface
  -- doivent raconter la même histoire.
  IF v_op OR public.is_platform_owner(v_owner) THEN
    RETURN jsonb_build_object(
      'plan',       'platform_owner',
      'limit',      NULL,
      'used',       v_used,
      'remaining',  NULL,
      'can_invite', true);
  END IF;

  -- Même résolution que current_plan(), sans son auto-limitation à l'appelant.
  SELECT COALESCE((
    SELECT CASE
      WHEN s.plan = 'free' THEN 'free'
      WHEN s.status = 'trialing' THEN
        CASE WHEN s.trial_end IS NOT NULL AND s.trial_end > now()
             THEN s.plan::text ELSE 'free' END
      WHEN s.status IN ('active','past_due') THEN s.plan::text
      WHEN s.status = 'canceled'
        AND s.current_period_end IS NOT NULL
        AND s.current_period_end > now() THEN s.plan::text
      ELSE 'free'
    END
    FROM public.subscriptions s
    WHERE s.user_id = v_owner
  ), 'free') INTO v_plan;

  v_limit := public.plan_seat_limit(v_plan);

  RETURN jsonb_build_object(
    'plan',       v_plan,
    'limit',      v_limit,
    'used',       v_used,
    'remaining',  CASE WHEN v_limit IS NULL THEN NULL
                       ELSE GREATEST(v_limit - v_used, 0) END,
    'can_invite', v_limit IS NULL OR v_used < v_limit
  );
END $$;

REVOKE ALL ON FUNCTION public.plan_seat_limit(text)   FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enforce_seat_limit()    FROM PUBLIC;
REVOKE ALL ON FUNCTION public.org_seat_usage(uuid)    FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.plan_seat_limit(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.org_seat_usage(uuid)  TO authenticated, service_role;

SELECT public.assert_rls_everywhere();

NOTIFY pgrst, 'reload schema';
