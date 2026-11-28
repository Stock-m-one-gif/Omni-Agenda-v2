-- =============================================================================
-- Suite de vérification — Phase 2
--
-- Chaque bloc échoue bruyamment si le correctif ne tient pas. La transaction
-- est annulée à la fin : aucune donnée n'est laissée derrière.
--
-- Usage :  psql -v ON_ERROR_STOP=1 -f supabase/tests/phase2_security.sql
-- =============================================================================
BEGIN;
SET LOCAL role postgres;

-- ---------------------------------------------------------------------------
-- Jeu d'essai : une organisation, quatre personnes.
--   alice   propriétaire de l'organisation
--   bob     manager                (doit pouvoir écrire — S2)
--   mallory membre d'une AUTRE org (ne doit rien pouvoir — S3)
--   eve     invitée non confirmée  (ne doit rien réclamer — S1)
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('aaaa0000-0000-0000-0000-000000000001', 'alice@test.local',   now()),
  ('bbbb0000-0000-0000-0000-000000000002', 'bob@test.local',     now()),
  ('cccc0000-0000-0000-0000-000000000003', 'mallory@test.local', now()),
  ('dddd0000-0000-0000-0000-000000000004', 'eve@test.local',     NULL);

-- handle_new_user() sème 3 agendas par compte, ce qui sature immédiatement le
-- quota FREE (3). On repart de zéro pour contrôler exactement ce qui existe.
DELETE FROM public.agendas
 WHERE user_id IN ('aaaa0000-0000-0000-0000-000000000001',
                   'bbbb0000-0000-0000-0000-000000000002',
                   'cccc0000-0000-0000-0000-000000000003',
                   'dddd0000-0000-0000-0000-000000000004');

INSERT INTO public.organizations (id, owner_id, name, slug) VALUES
  ('0ce70000-0000-0000-0000-00000000000a', 'aaaa0000-0000-0000-0000-000000000001', 'Acme',  'acme'),
  ('0ce70000-0000-0000-0000-00000000000b', 'cccc0000-0000-0000-0000-000000000003', 'Other', 'other');

-- Depuis 20260825000001, la limite de sièges s'applique : FREE n'en accorde
-- qu'un seul. Ce scénario a besoin d'une équipe, donc le propriétaire d'Acme
-- est passé en BUSINESS (25 sièges) — c'est le plan qu'un vrai client
-- utilisant ces fonctionnalités aurait de toute façon.
INSERT INTO public.subscriptions (user_id, plan, status) VALUES
  ('aaaa0000-0000-0000-0000-000000000001', 'business', 'active'),
  ('cccc0000-0000-0000-0000-000000000003', 'business', 'active')
ON CONFLICT (user_id) DO UPDATE SET plan = 'business', status = 'active';

INSERT INTO public.organization_members (organization_id, user_id, role, status) VALUES
  ('0ce70000-0000-0000-0000-00000000000a', 'aaaa0000-0000-0000-0000-000000000001', 'owner',   'active'),
  ('0ce70000-0000-0000-0000-00000000000a', 'bbbb0000-0000-0000-0000-000000000002', 'manager', 'active'),
  ('0ce70000-0000-0000-0000-00000000000b', 'cccc0000-0000-0000-0000-000000000003', 'owner',   'active');

-- Invitation en attente pour eve, au rôle admin — l'appât de S1.
INSERT INTO public.organization_members (organization_id, user_id, email, role, status)
VALUES ('0ce70000-0000-0000-0000-00000000000a', NULL, 'eve@test.local', 'admin', 'invited');

-- Agenda d'organisation créé par le manager, et agenda personnel de mallory.
INSERT INTO public.agendas (id, user_id, organization_id, name, color) VALUES
  ('a6e10000-0000-0000-0000-0000000000a1', 'bbbb0000-0000-0000-0000-000000000002',
   '0ce70000-0000-0000-0000-00000000000a', 'Agenda equipe', '#8b5cf6'),
  ('a6e10000-0000-0000-0000-0000000000a2', 'cccc0000-0000-0000-0000-000000000003',
   NULL, 'Perso mallory', '#8b5cf6');


-- ===========================================================================
-- S1 — un e-mail non confirmé ne réclame rien
-- ===========================================================================
SELECT set_config('request.jwt.claims',
  '{"sub":"dddd0000-0000-0000-0000-000000000004","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE claimed integer;
BEGIN
  claimed := public.claim_org_invitations();
  IF claimed <> 0 THEN
    RAISE EXCEPTION 'ECHEC S1 : un compte non confirmé a réclamé % invitation(s)', claimed;
  END IF;
  RAISE NOTICE 'OK S1a — un e-mail non confirmé ne réclame aucune invitation';
END $$;

SET LOCAL role postgres;
DO $$
DECLARE st text;
BEGIN
  SELECT status INTO st FROM public.organization_members
   WHERE lower(email) = 'eve@test.local';
  IF st <> 'invited' THEN
    RAISE EXCEPTION 'ECHEC S1 : l''invitation est passée à % au lieu de rester invited', st;
  END IF;
  RAISE NOTICE 'OK S1b — l''invitation reste intacte, réclamable après confirmation';
END $$;

-- Et une fois l'adresse confirmée, le chemin légitime fonctionne toujours.
UPDATE auth.users SET email_confirmed_at = now()
 WHERE id = 'dddd0000-0000-0000-0000-000000000004';

SELECT set_config('request.jwt.claims',
  '{"sub":"dddd0000-0000-0000-0000-000000000004","role":"authenticated"}', true);
SET LOCAL role authenticated;

-- Depuis 20260825000002, claim_org_invitations() n'accorde PLUS aucune
-- adhésion, même à un compte confirmé : rejoindre une organisation passe
-- désormais uniquement par accept_org_invitation(jeton). L'adhésion par simple
-- correspondance d'e-mail était précisément le trou que S1 ne bouchait qu'à
-- moitié. Ce test vérifie donc l'absence d'effet, et la couverture de la
-- nouvelle voie vit dans supabase/tests/invite_tokens.sql.
DO $$
DECLARE claimed integer; st text;
BEGIN
  claimed := public.claim_org_invitations();
  IF claimed <> 0 THEN
    RAISE EXCEPTION 'ECHEC S1c : claim a accordé % adhésion(s) alors qu''il ne doit plus rien accorder', claimed;
  END IF;

  SET LOCAL role postgres;
  SELECT status::text INTO st FROM public.organization_members
   WHERE lower(email) = 'eve@test.local';
  IF st <> 'invited' THEN
    RAISE EXCEPTION 'ECHEC S1c : l''invitation est passée à % sans jeton', st;
  END IF;
  RAISE NOTICE 'OK S1c — même confirmé, aucun accès sans jeton (le lien est obligatoire)';
END $$;


-- ===========================================================================
-- S2 — le manager peut écrire dans l'agenda de son organisation
-- ===========================================================================
SET LOCAL role postgres;
SELECT set_config('request.jwt.claims',
  '{"sub":"bbbb0000-0000-0000-0000-000000000002","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
BEGIN
  IF NOT public.has_event_perm(
       'a6e10000-0000-0000-0000-0000000000a1',
       'bbbb0000-0000-0000-0000-000000000002', NULL, 'task',
       'bbbb0000-0000-0000-0000-000000000002', 'create') THEN
    RAISE EXCEPTION 'ECHEC S2 : le manager n''a pas le droit de créer';
  END IF;
  IF NOT public.has_agenda_perm(
       'a6e10000-0000-0000-0000-0000000000a1',
       'bbbb0000-0000-0000-0000-000000000002', 'events.edit') THEN
    RAISE EXCEPTION 'ECHEC S2 : le manager n''a pas le droit d''éditer l''agenda';
  END IF;
  RAISE NOTICE 'OK S2a — le manager est habilité par les deux fonctions';
END $$;

-- La preuve qui compte : une insertion réelle sous RLS.
INSERT INTO public.events (user_id, agenda_id, organization_id, title, date, type)
VALUES ('bbbb0000-0000-0000-0000-000000000002',
        'a6e10000-0000-0000-0000-0000000000a1',
        '0ce70000-0000-0000-0000-00000000000a',
        'Tache creee par le manager', CURRENT_DATE, 'task');

DO $$
BEGIN
  RAISE NOTICE 'OK S2b — le manager insère réellement un événement (RLS active)';
END $$;

-- Un simple membre sans permission explicite reste bloqué.
SET LOCAL role postgres;
INSERT INTO auth.users (id, email, email_confirmed_at)
VALUES ('eeee0000-0000-0000-0000-000000000005', 'member@test.local', now());
DELETE FROM public.agendas WHERE user_id = 'eeee0000-0000-0000-0000-000000000005';
INSERT INTO public.organization_members (organization_id, user_id, role, status)
VALUES ('0ce70000-0000-0000-0000-00000000000a', 'eeee0000-0000-0000-0000-000000000005', 'member', 'active');
-- (le siège est couvert par l'abonnement BUSINESS d'Acme, cf. plus haut)

SELECT set_config('request.jwt.claims',
  '{"sub":"eeee0000-0000-0000-0000-000000000005","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE blocked boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.events (user_id, agenda_id, organization_id, title, date, type)
    VALUES ('eeee0000-0000-0000-0000-000000000005',
            'a6e10000-0000-0000-0000-0000000000a1',
            '0ce70000-0000-0000-0000-00000000000a',
            'Ne doit pas passer', CURRENT_DATE, 'task');
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  IF NOT blocked THEN
    RAISE EXCEPTION 'ECHEC S2 : un simple membre a pu écrire — le rang a été trop abaissé';
  END IF;
  RAISE NOTICE 'OK S2c — un simple membre reste bloqué (le rang n''a pas été trop abaissé)';
END $$;


-- ===========================================================================
-- S3 — organization_id ne peut pas diverger de l'agenda parent
-- ===========================================================================
SET LOCAL role postgres;
SELECT set_config('request.jwt.claims',
  '{"sub":"cccc0000-0000-0000-0000-000000000003","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE blocked boolean := false;
BEGIN
  -- mallory pointe son agenda personnel mais déclare l'organisation d'Acme.
  BEGIN
    INSERT INTO public.events (user_id, agenda_id, organization_id, title, date, type)
    VALUES ('cccc0000-0000-0000-0000-000000000003',
            'a6e10000-0000-0000-0000-0000000000a2',
            '0ce70000-0000-0000-0000-00000000000a',
            'Injection dans les stats d''Acme', CURRENT_DATE, 'task');
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN blocked := true;
  END;
  IF NOT blocked THEN
    RAISE EXCEPTION 'ECHEC S3 : injection inter-organisations acceptée';
  END IF;
  RAISE NOTICE 'OK S3a — une organisation étrangère est refusée';
END $$;

-- L'écriture personnelle légitime continue de fonctionner, et organization_id
-- est normalisé à NULL même s'il n'est pas fourni.
INSERT INTO public.events (user_id, agenda_id, title, date, type)
VALUES ('cccc0000-0000-0000-0000-000000000003',
        'a6e10000-0000-0000-0000-0000000000a2',
        'Evenement perso legitime', CURRENT_DATE, 'task');

SET LOCAL role postgres;
DO $$
DECLARE org uuid; n integer;
BEGIN
  SELECT organization_id INTO org FROM public.events
   WHERE title = 'Evenement perso legitime';
  IF org IS NOT NULL THEN
    RAISE EXCEPTION 'ECHEC S3 : organization_id vaut % au lieu de NULL', org;
  END IF;

  SELECT count(*) INTO n FROM public.events
   WHERE organization_id = '0ce70000-0000-0000-0000-00000000000a'
     AND user_id = 'cccc0000-0000-0000-0000-000000000003';
  IF n <> 0 THEN
    RAISE EXCEPTION 'ECHEC S3 : % ligne(s) étrangère(s) dans les stats d''Acme', n;
  END IF;
  RAISE NOTICE 'OK S3b — l''écriture personnelle passe, les stats d''Acme sont propres';
END $$;


-- ===========================================================================
-- S5 — un code promo à un usage par personne ne peut pas être doublé
-- ===========================================================================
INSERT INTO public.promo_codes (id, code, target_plan, discount_type, discount_value,
                                max_uses_per_user, active)
VALUES ('9401c000-0000-0000-0000-0000000000c1', 'LANCEMENT50', 'pro', 'percent', 50, 1, true);

DO $$
DECLARE blocked boolean := false; n integer;
BEGIN
  INSERT INTO public.promo_code_redemptions (promo_code_id, user_id, discount_applied_cents)
  VALUES ('9401c000-0000-0000-0000-0000000000c1',
          'aaaa0000-0000-0000-0000-000000000001', 250);

  BEGIN
    INSERT INTO public.promo_code_redemptions (promo_code_id, user_id, discount_applied_cents)
    VALUES ('9401c000-0000-0000-0000-0000000000c1',
            'aaaa0000-0000-0000-0000-000000000001', 250);
  EXCEPTION WHEN unique_violation THEN blocked := true;
  END;

  IF NOT blocked THEN
    RAISE EXCEPTION 'ECHEC S5 : une seconde rédemption par le même compte a été acceptée';
  END IF;

  SELECT count(*) INTO n FROM public.promo_code_redemptions
   WHERE promo_code_id = '9401c000-0000-0000-0000-0000000000c1';
  IF n <> 1 THEN
    RAISE EXCEPTION 'ECHEC S5 : % rédemptions enregistrées, attendu 1', n;
  END IF;

  -- Un autre utilisateur doit toujours pouvoir utiliser le code.
  INSERT INTO public.promo_code_redemptions (promo_code_id, user_id, discount_applied_cents)
  VALUES ('9401c000-0000-0000-0000-0000000000c1',
          'bbbb0000-0000-0000-0000-000000000002', 250);

  RAISE NOTICE 'OK S5 — un compte = une rédemption, les autres comptes ne sont pas gênés';
END $$;


-- ===========================================================================
-- FORCE RLS partout
-- ===========================================================================
DO $$
DECLARE n integer;
BEGIN
  PERFORM public.assert_rls_everywhere();

  SELECT count(*) INTO n
    FROM pg_class c JOIN pg_namespace n2 ON n2.oid = c.relnamespace
   WHERE n2.nspname = 'public' AND c.relkind = 'r' AND c.relforcerowsecurity = true;

  RAISE NOTICE 'OK RLS — % tables en RLS + FORCE, garde en place', n;
END $$;

ROLLBACK;
