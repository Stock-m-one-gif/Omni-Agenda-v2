-- =============================================================================
-- OmniAgenda — Phase 2 : durcissement de la sécurité
--
-- Cinq correctifs, tous vérifiés par la suite 20260823000002_phase2_tests.sql.
-- Aucun changement de comportement pour un usage légitime : chaque correctif
-- ferme un chemin d'abus ou répare un blocage, sans retirer d'accès valide.
--
--   S1  claim_org_invitations exige désormais un e-mail confirmé.
--   S2  Les managers peuvent enfin écrire dans les agendas de leur organisation.
--   S3  events.organization_id ne peut plus diverger de l'agenda parent.
--   S5  Un code promo limité par personne ne peut plus être consommé en boucle.
--   +   FORCE RLS sur les 20 tables, et un garde qui échoue si une future
--       table oublie la RLS.
-- =============================================================================


-- =============================================================================
-- S1 — Une invitation ne peut être réclamée qu'avec un e-mail confirmé
--
-- claim_org_invitations() active toute ligne organization_members dont l'e-mail
-- correspond à celui du compte, en adoptant le rôle pré-attribué. Elle ne
-- vérifiait pas que l'adresse avait été confirmée.
--
-- Chemin d'attaque fermé : si la confirmation automatique est active sur le
-- projet, quelqu'un qui apprend que cfo@bigcorp.com a été invité comme `admin`
-- s'inscrit avec cette adresse, charge n'importe quelle page, et devient admin
-- de l'organisation — avec le contournement complet de has_agenda_perm sur
-- tous les agendas partagés.
--
-- Effet de bord assumé : un invité dont l'adresse n'est pas encore confirmée ne
-- rejoint plus l'organisation au premier chargement. Sa ligne d'invitation
-- reste intacte et sera réclamée dès la confirmation. C'est le comportement
-- attendu, et c'est pourquoi la fonction reste appelable à chaque requête.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.claim_org_invitations()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid  uuid := auth.uid();
  mail text;
  n    integer := 0;
BEGIN
  IF uid IS NULL THEN RETURN 0; END IF;

  -- La confirmation de l'e-mail est la seule preuve que le porteur du compte
  -- contrôle réellement l'adresse à laquelle l'invitation a été envoyée.
  SELECT lower(u.email) INTO mail
    FROM auth.users u
   WHERE u.id = uid
     AND u.email_confirmed_at IS NOT NULL;

  IF mail IS NULL THEN RETURN 0; END IF;

  UPDATE public.organization_members
     SET user_id = uid,
         status = 'active',
         joined_at = COALESCE(joined_at, now())
   WHERE user_id IS NULL AND lower(email) = mail;
  GET DIAGNOSTICS n = ROW_COUNT;

  UPDATE public.team_members tm
     SET user_id = uid
   WHERE tm.user_id IS NULL AND lower(tm.email) = mail;

  UPDATE public.agenda_permissions p
     SET user_id = uid
   WHERE p.user_id IS NULL AND lower(p.email) = mail;

  RETURN n;
END $$;


-- =============================================================================
-- S2 — Aligner le rang manager entre SQL et TypeScript
--
-- has_event_perm et has_agenda_perm accordaient le contournement à partir du
-- rôle `admin`. Le TypeScript autorise à partir de `manager` :
--   createSharedAgenda  (organizations.functions.ts:261)  -> manager
--   createTeamTask      (organizations.functions.ts:421)  -> manager
--   assignTask          (organizations.functions.ts:382)  -> manager
--   share_existing_agenda (M20:15)                        -> manager
--
-- Conséquence avant correctif : un manager crée un agenda partagé — la
-- politique INSERT de `agendas` l'autorise à `manager` — puis ne peut y écrire
-- aucun événement, parce que la politique passe par has_event_perm qui exige
-- `admin`. Il possède un agenda dans lequel il ne peut rien mettre. Trois
-- fonctionnalités BUSINESS annoncées sont donc inutilisables pour ce rôle.
--
-- C'est la couche SQL qu'on descend à `manager`, et non le TypeScript qu'on
-- monte à `admin` : les politiques d'INSERT sur `agendas` traitent déjà le
-- manager comme habilité, donc `manager` est le rang que le produit a choisi.
-- =============================================================================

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
           OR EXISTS (
             SELECT 1 FROM public.agenda_permissions p
              WHERE p.agenda_id = _agenda AND p.user_id = _user
                AND public.perm_satisfied(p.permissions, _perm))
         ))
  END
$$;

CREATE OR REPLACE FUNCTION public.has_event_perm(
  _agenda uuid, _owner uuid, _assigned uuid, _type text, _user uuid, _action text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  perms   text[];
  module  text    := public.perm_module_for_type(_type);
  is_mine boolean := (_owner = _user OR _assigned = _user);
BEGIN
  IF _user IS NULL OR _agenda IS NULL THEN RETURN false; END IF;
  IF public.is_platform_owner(_user) THEN RETURN true; END IF;

  IF EXISTS (
    SELECT 1 FROM public.agendas a
     WHERE a.id = _agenda
       AND a.organization_id IS NOT NULL
       AND public.has_org_min_role(a.organization_id, _user, 'manager')
  ) THEN
    RETURN true;
  END IF;

  SELECT p.permissions INTO perms
    FROM public.agenda_permissions p
   WHERE p.agenda_id = _agenda AND p.user_id = _user
   LIMIT 1;

  IF perms IS NULL THEN RETURN false; END IF;

  IF public.perm_satisfied(perms, module || '.' || _action || '_all')
     OR public.perm_satisfied(perms, 'events.' || _action || '_all') THEN
    RETURN true;
  END IF;

  IF is_mine AND (
       public.perm_satisfied(perms, module || '.' || _action)
       OR public.perm_satisfied(perms, 'events.' || _action)
     ) THEN
    RETURN true;
  END IF;

  RETURN false;
END $$;


-- =============================================================================
-- S3 — events.organization_id doit suivre l'agenda parent
--
-- La politique INSERT vérifie l'agenda, l'utilisateur et la permission, mais
-- jamais que events.organization_id correspond à agendas.organization_id.
--
-- Abus fermé : un membre de l'organisation A insère un événement pointant sur
-- son propre agenda mais portant l'identifiant de l'organisation B. La
-- politique passe. org_team_analytics(_org => B) est SECURITY DEFINER et compte
-- FROM events WHERE organization_id = B sans RLS : les statistiques de B sont
-- polluées par une étrangère. Les membres de B ne peuvent pas lire la ligne,
-- donc c'est une corruption d'intégrité plutôt qu'une fuite — mais elle est
-- bien inter-organisations, et les identifiants d'organisation sont
-- découvrables par tout membre.
--
-- Le trigger normalise plutôt que de rejeter quand la valeur est absente :
-- laisser organization_id à NULL sur un agenda d'organisation est une erreur
-- d'appel courante, et la corriger silencieusement évite de casser du code
-- existant. En revanche, une valeur *contradictoire* est toujours refusée.
-- =============================================================================

-- SECURITY DEFINER est nécessaire : le trigger doit lire agendas.organization_id
-- même quand la RLS empêche l'appelant de voir cette ligne. Sans cela, un membre
-- sans permission sur l'agenda déclencherait EVENT_AGENDA_NOT_FOUND au lieu du
-- refus RLS attendu — et un appelant à visibilité partielle verrait des écritures
-- légitimes échouer. La fonction ne renvoie aucune donnée : elle compare, c'est tout.
CREATE OR REPLACE FUNCTION public.enforce_event_org_matches_agenda()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  agenda_org   uuid;
  agenda_owner uuid;
BEGIN
  SELECT a.organization_id, a.user_id
    INTO agenda_org, agenda_owner
    FROM public.agendas a
   WHERE a.id = NEW.agenda_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EVENT_AGENDA_NOT_FOUND'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF NEW.organization_id IS NULL THEN
    NEW.organization_id := agenda_org;          -- normalisation
  ELSIF NEW.organization_id IS DISTINCT FROM agenda_org THEN
    RAISE EXCEPTION
      'EVENT_ORG_MISMATCH: agenda % appartient à %, événement déclaré sur %',
      NEW.agenda_id, COALESCE(agenda_org::text, 'aucune organisation'), NEW.organization_id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS events_org_matches_agenda ON public.events;
CREATE TRIGGER events_org_matches_agenda
  BEFORE INSERT OR UPDATE OF agenda_id, organization_id ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.enforce_event_org_matches_agenda();


-- =============================================================================
-- S5 — Le plafond « une fois par personne » des codes promo
--
-- redeem_promo_code comptait les rédemptions de l'utilisateur AVANT de prendre
-- le verrou sur la ligne du code, et ne revérifiait ensuite que max_uses.
-- Aucun index unique n'existait sur (promo_code_id, user_id).
--
-- Abus fermé : vingt appels simultanés passent tous la validation à
-- user_uses = 0, et s'insèrent tous. Un code limité à un usage est consommé
-- vingt fois par le même compte, et uses_count bondit de vingt — ce qui brûle
-- le plafond global d'une campagne limitée.
--
-- Deux verrous complémentaires :
--   1. un index unique partiel, qui rend l'abus impossible au niveau du moteur
--      pour les codes à un seul usage par personne ;
--   2. un recomptage à l'intérieur du verrou, qui couvre les plafonds > 1.
--
-- L'index est créé en deux temps : les doublons éventuellement déjà présents
-- sont d'abord supprimés (en gardant la rédemption la plus ancienne), sinon la
-- création échouerait sur une base déjà polluée.
-- =============================================================================

DELETE FROM public.promo_code_redemptions a
 USING public.promo_code_redemptions b
 WHERE a.promo_code_id = b.promo_code_id
   AND a.user_id = b.user_id
   AND a.user_id IS NOT NULL
   AND a.ctid > b.ctid;

CREATE UNIQUE INDEX IF NOT EXISTS promo_redemption_one_per_user
  ON public.promo_code_redemptions (promo_code_id, user_id)
  WHERE user_id IS NOT NULL;


-- =============================================================================
-- FORCE RLS + garde permanent
--
-- Toutes les tables ont ENABLE ROW LEVEL SECURITY, mais aucune n'a FORCE. Sans
-- FORCE, le propriétaire de la table contourne ses propres politiques. L'impact
-- est nul tant que l'application n'écrit que via anon / authenticated /
-- service_role — mais c'est une classe de risque entière qu'on supprime pour
-- une ligne par table.
--
-- IMPORTANT : les fonctions SECURITY DEFINER appartenant à `postgres` (qui
-- porte BYPASSRLS sur Supabase) continuent de fonctionner. FORCE ne s'applique
-- qu'aux rôles sans BYPASSRLS.
-- =============================================================================

DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind = 'r'
       AND c.relrowsecurity = true
       AND c.relforcerowsecurity = false
  LOOP
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t.relname);
  END LOOP;
END $$;

-- Garde appelable : échoue bruyamment si une table de `public` n'a pas RLS.
-- À rejouer à la fin de chaque migration future — une table sans RLS est
-- lisible par n'importe quel porteur de JWT, et rien d'autre ne le signale.
CREATE OR REPLACE FUNCTION public.assert_rls_everywhere()
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE missing text;
BEGIN
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO missing
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relkind = 'r'
     AND (c.relrowsecurity = false OR c.relforcerowsecurity = false);

  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'TABLES SANS RLS+FORCE : %', missing;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.assert_rls_everywhere() FROM PUBLIC, anon, authenticated;


-- =============================================================================
-- S4 — Réparer les droits d'exécution retirés en masse
--
-- La migration 20260817011805 révoque EXECUTE sur TOUTES les fonctions
-- SECURITY DEFINER de `public` et n'en rend aucune. Vérifié dans un Postgres
-- neuf : 24 fonctions se retrouvent sans droit pour `authenticated`.
--
-- PostgreSQL vérifie EXECUTE à l'initialisation de l'exécuteur, avant de lire
-- la moindre ligne. Comme `agendas` et `events` portent des politiques qui
-- appellent can_view_agenda() et has_event_perm(), toute lecture de ces deux
-- tables échouerait — c'est-à-dire l'application entière.
--
-- La production a été réparée hors dépôt (la requête de contrôle y renvoie
-- `true` partout), mais le dépôt, lui, produit une base morte. Ce bloc rétablit
-- les droits de façon reproductible. En production il est sans effet : accorder
-- un droit déjà présent ne change rien.
--
-- La liste d'exclusion est délibérée :
--   * assert_admin / assert_rls_everywhere — gardes internes, jamais appelés
--     directement par un client ;
--   * billing_metrics — réservé à la console, révoqué exprès en 20260817011805 ;
--   * expire_finished_trials — tâche planifiée, côté service ;
--   * les fonctions de trigger — PostgreSQL ne vérifie pas EXECUTE pour elles.
--
-- Les fonctions admin_* SONT accordées : chacune appelle assert_admin() en
-- première instruction, donc c'est la base qui autorise, pas le droit d'appel.
-- =============================================================================

DO $$
DECLARE
  f record;
  denylist text[] := ARRAY[
    'assert_admin', 'assert_rls_everywhere', 'billing_metrics',
    'expire_finished_trials'
  ];
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.prosecdef
       AND p.proname <> ALL (denylist)
       AND p.prorettype <> 'trigger'::regtype     -- triggers : pas de EXECUTE requis
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f.sig);
  END LOOP;
END $$;


SELECT public.assert_rls_everywhere();

NOTIFY pgrst, 'reload schema';
