-- =============================================================================
-- Suite de vérification — limite de sièges
-- Transaction annulée à la fin : aucune donnée laissée derrière.
-- =============================================================================
BEGIN;
SET LOCAL role postgres;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('11110000-0000-0000-0000-000000000001', 'patron@test.local', now()),
  ('22220000-0000-0000-0000-000000000002', 'invite@test.local', now());

DELETE FROM public.agendas
 WHERE user_id IN ('11110000-0000-0000-0000-000000000001',
                   '22220000-0000-0000-0000-000000000002');

INSERT INTO public.organizations (id, owner_id, name, slug)
VALUES ('0a9a0000-0000-0000-0000-00000000000f',
        '11110000-0000-0000-0000-000000000001', 'Test SARL', 'test-sarl');

-- Le propriétaire occupe le siège 1/1 du plan FREE.
INSERT INTO public.organization_members (organization_id, user_id, role, status)
VALUES ('0a9a0000-0000-0000-0000-00000000000f',
        '11110000-0000-0000-0000-000000000001', 'owner', 'active');


-- ===========================================================================
-- 1. FREE : la deuxième invitation est refusée
-- ===========================================================================
DO $$
DECLARE bloque boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.organization_members (organization_id, email, role, status)
    VALUES ('0a9a0000-0000-0000-0000-00000000000f', 'invite@test.local', 'manager', 'invited');
  EXCEPTION WHEN check_violation THEN bloque := true;
  END;
  IF NOT bloque THEN
    RAISE EXCEPTION 'ECHEC : un compte FREE (1 siège) a pu inviter un second membre';
  END IF;
  RAISE NOTICE 'OK 1 — FREE bloque au-delà de 1 siège';
END $$;


-- ===========================================================================
-- 2. BUSINESS : la même invitation passe
-- ===========================================================================
INSERT INTO public.subscriptions (user_id, plan, status)
VALUES ('11110000-0000-0000-0000-000000000001', 'business', 'active')
ON CONFLICT (user_id) DO UPDATE SET plan = 'business', status = 'active';

INSERT INTO public.organization_members (organization_id, email, role, status)
VALUES ('0a9a0000-0000-0000-0000-00000000000f', 'invite@test.local', 'manager', 'invited');

DO $$
BEGIN
  RAISE NOTICE 'OK 2 — BUSINESS autorise l''invitation';
END $$;


-- ===========================================================================
-- 3. Pas de doublon : le même e-mail ne peut pas être invité deux fois
-- ===========================================================================
DO $$
DECLARE bloque boolean := false; n integer;
BEGIN
  BEGIN
    INSERT INTO public.organization_members (organization_id, email, role, status)
    VALUES ('0a9a0000-0000-0000-0000-00000000000f', 'INVITE@test.local', 'member', 'invited');
  EXCEPTION WHEN unique_violation THEN bloque := true;
  END;
  IF NOT bloque THEN
    RAISE EXCEPTION 'ECHEC : doublon d''invitation accepté';
  END IF;

  SELECT count(*) INTO n FROM public.organization_members
   WHERE organization_id = '0a9a0000-0000-0000-0000-00000000000f'
     AND lower(email) = 'invite@test.local';
  IF n <> 1 THEN
    RAISE EXCEPTION 'ECHEC : % invitations pour le même e-mail, attendu 1', n;
  END IF;
  RAISE NOTICE 'OK 3 — un e-mail = une seule invitation (casse insensible)';
END $$;


-- ===========================================================================
-- 4. BUSINESS s'arrête bien à 25 sièges
-- ===========================================================================
DO $$
DECLARE i integer; bloque boolean := false; n integer;
BEGIN
  FOR i IN 3..25 LOOP
    INSERT INTO public.organization_members (organization_id, email, role, status)
    VALUES ('0a9a0000-0000-0000-0000-00000000000f',
            'membre' || i || '@test.local', 'member', 'invited');
  END LOOP;

  SELECT count(*) INTO n FROM public.organization_members
   WHERE organization_id = '0a9a0000-0000-0000-0000-00000000000f' AND status <> 'removed';
  IF n <> 25 THEN
    RAISE EXCEPTION 'ECHEC : % sièges occupés, attendu 25', n;
  END IF;

  BEGIN
    INSERT INTO public.organization_members (organization_id, email, role, status)
    VALUES ('0a9a0000-0000-0000-0000-00000000000f', 'membre26@test.local', 'member', 'invited');
  EXCEPTION WHEN check_violation THEN bloque := true;
  END;
  IF NOT bloque THEN
    RAISE EXCEPTION 'ECHEC : le 26e siège est passé alors que BUSINESS en accorde 25';
  END IF;
  RAISE NOTICE 'OK 4 — BUSINESS s''arrête exactement à 25 sièges';
END $$;


-- ===========================================================================
-- 5. Retirer un membre libère son siège
-- ===========================================================================
DO $$
DECLARE n integer;
BEGIN
  UPDATE public.organization_members SET status = 'removed'
   WHERE organization_id = '0a9a0000-0000-0000-0000-00000000000f'
     AND email = 'membre25@test.local';

  INSERT INTO public.organization_members (organization_id, email, role, status)
  VALUES ('0a9a0000-0000-0000-0000-00000000000f', 'remplacant@test.local', 'member', 'invited');

  SELECT count(*) INTO n FROM public.organization_members
   WHERE organization_id = '0a9a0000-0000-0000-0000-00000000000f' AND status <> 'removed';
  IF n <> 25 THEN
    RAISE EXCEPTION 'ECHEC : % sièges après remplacement, attendu 25', n;
  END IF;
  RAISE NOTICE 'OK 5 — retirer un membre libère bien un siège';
END $$;


-- ===========================================================================
-- 6. Le propriétaire n'est jamais bloqué par sa propre limite
-- ===========================================================================
INSERT INTO auth.users (id, email, email_confirmed_at)
VALUES ('33330000-0000-0000-0000-000000000003', 'patron2@test.local', now());
DELETE FROM public.agendas WHERE user_id = '33330000-0000-0000-0000-000000000003';

INSERT INTO public.organizations (id, owner_id, name, slug)
VALUES ('0a9a0000-0000-0000-0000-00000000000e',
        '33330000-0000-0000-0000-000000000003', 'Solo', 'solo');

INSERT INTO public.organization_members (organization_id, user_id, role, status)
VALUES ('0a9a0000-0000-0000-0000-00000000000e',
        '33330000-0000-0000-0000-000000000003', 'owner', 'active');

DO $$
BEGIN
  RAISE NOTICE 'OK 6 — un propriétaire FREE crée son organisation sans blocage';
END $$;


-- ===========================================================================
-- 7. org_seat_usage() renvoie des chiffres exacts au membre
-- ===========================================================================
SELECT set_config('request.jwt.claims',
  '{"sub":"33330000-0000-0000-0000-000000000003","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE r jsonb;
BEGIN
  r := public.org_seat_usage('0a9a0000-0000-0000-0000-00000000000e');
  IF (r ->> 'plan') <> 'free' THEN
    RAISE EXCEPTION 'ECHEC : plan renvoyé = %', r ->> 'plan';
  END IF;
  IF (r ->> 'used')::int <> 1 OR (r ->> 'limit')::int <> 1 THEN
    RAISE EXCEPTION 'ECHEC : sièges = %/%', r ->> 'used', r ->> 'limit';
  END IF;
  IF (r ->> 'can_invite')::boolean THEN
    RAISE EXCEPTION 'ECHEC : can_invite vrai alors que la limite est atteinte';
  END IF;
  RAISE NOTICE 'OK 7 — org_seat_usage : plan=%, %/% sièges, can_invite=%',
    r ->> 'plan', r ->> 'used', r ->> 'limit', r ->> 'can_invite';
END $$;


-- ===========================================================================
-- 8. Un étranger ne peut pas lire les sièges d'une autre organisation
-- ===========================================================================
SET LOCAL role postgres;
SELECT set_config('request.jwt.claims',
  '{"sub":"22220000-0000-0000-0000-000000000002","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE bloque boolean := false;
BEGIN
  BEGIN
    PERFORM public.org_seat_usage('0a9a0000-0000-0000-0000-00000000000e');
  EXCEPTION WHEN others THEN bloque := true;
  END;
  IF NOT bloque THEN
    RAISE EXCEPTION 'ECHEC : un non-membre a lu les sièges d''une organisation';
  END IF;
  RAISE NOTICE 'OK 8 — org_seat_usage refuse les non-membres';
END $$;

-- ===========================================================================
-- 9. Le Platform Owner (exploitant du SaaS) n'a aucune limite de sièges
-- ===========================================================================
SET LOCAL role postgres;

INSERT INTO auth.users (id, email, email_confirmed_at)
VALUES ('9f9f0000-0000-0000-0000-000000000009', 'exploitant@test.local', now());
DELETE FROM public.agendas WHERE user_id = '9f9f0000-0000-0000-0000-000000000009';

DELETE FROM public.platform_roles WHERE role = 'platform_owner';
INSERT INTO public.platform_roles (user_id, role)
VALUES ('9f9f0000-0000-0000-0000-000000000009', 'platform_owner');

INSERT INTO public.organizations (id, owner_id, name, slug)
VALUES ('0a9a0000-0000-0000-0000-00000000000d',
        '9f9f0000-0000-0000-0000-000000000009', 'Exploitation', 'exploitation');

INSERT INTO public.organization_members (organization_id, user_id, role, status)
VALUES ('0a9a0000-0000-0000-0000-00000000000d',
        '9f9f0000-0000-0000-0000-000000000009', 'owner', 'active');

DO $$
DECLARE i integer; n integer;
BEGIN
  -- Aucun abonnement : le plan résolu est 'free' (1 siège). Le Platform Owner
  -- doit malgré tout pouvoir dépasser largement cette limite.
  FOR i IN 1..30 LOOP
    INSERT INTO public.organization_members (organization_id, email, role, status)
    VALUES ('0a9a0000-0000-0000-0000-00000000000d',
            'staff' || i || '@test.local', 'member', 'invited');
  END LOOP;

  SELECT count(*) INTO n FROM public.organization_members
   WHERE organization_id = '0a9a0000-0000-0000-0000-00000000000d' AND status <> 'removed';
  IF n <> 31 THEN
    RAISE EXCEPTION 'ECHEC 9 : % sièges, attendu 31 (le Platform Owner a été limité)', n;
  END IF;
  RAISE NOTICE 'OK 9 — le Platform Owner dépasse toute limite (31 sièges sur un plan free)';
END $$;

-- ===========================================================================
-- 10. L'écran doit dire au Platform Owner qu'il peut inviter
-- ===========================================================================
SET LOCAL role postgres;
SELECT set_config('request.jwt.claims',
  '{"sub":"9f9f0000-0000-0000-0000-000000000009","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE r jsonb;
BEGIN
  r := public.org_seat_usage('0a9a0000-0000-0000-0000-00000000000d');
  IF NOT (r ->> 'can_invite')::boolean THEN
    RAISE EXCEPTION 'ECHEC 10 : l''écran refuse au Platform Owner d''inviter (plan=%, %/%)',
      r ->> 'plan', r ->> 'used', r ->> 'limit';
  END IF;
  IF (r ->> 'limit') IS NOT NULL THEN
    RAISE EXCEPTION 'ECHEC 10 : une limite est affichée au Platform Owner (%)', r ->> 'limit';
  END IF;
  RAISE NOTICE 'OK 10 — l''écran affiche « illimité » au Platform Owner (plan=%)', r ->> 'plan';
END $$;

ROLLBACK;
