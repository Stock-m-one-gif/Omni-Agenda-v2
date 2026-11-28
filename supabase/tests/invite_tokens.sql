-- =============================================================================
-- Suite de vérification — invitations par lien signé
-- =============================================================================
BEGIN;
SET LOCAL role postgres;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('b0550000-0000-0000-0000-000000000001', 'patron@test.local',   now()),
  ('c01e0000-0000-0000-0000-000000000002', 'collegue@test.local', now()),
  ('bad00000-0000-0000-0000-000000000003', 'pirate@test.local',   now()),
  ('4e130000-0000-0000-0000-000000000004', 'pasconfirme@test.local', NULL);

DELETE FROM public.agendas WHERE user_id IN (
  'b0550000-0000-0000-0000-000000000001','c01e0000-0000-0000-0000-000000000002',
  'bad00000-0000-0000-0000-000000000003','4e130000-0000-0000-0000-000000000004');

INSERT INTO public.organizations (id, owner_id, name, slug)
VALUES ('06a10000-0000-0000-0000-00000000000a',
        'b0550000-0000-0000-0000-000000000001', 'Acme', 'acme');

INSERT INTO public.organization_members (organization_id, user_id, role, status)
VALUES ('06a10000-0000-0000-0000-00000000000a',
        'b0550000-0000-0000-0000-000000000001', 'owner', 'active');

-- BUSINESS : sinon la limite d'un siège bloque toute invitation.
INSERT INTO public.subscriptions (user_id, plan, status)
VALUES ('b0550000-0000-0000-0000-000000000001', 'business', 'active')
ON CONFLICT (user_id) DO UPDATE SET plan = 'business', status = 'active';

CREATE TEMP TABLE jeton (t text);
-- Le test bascule entre les rôles postgres / authenticated / anon ; la table
-- de travail doit rester lisible dans tous les cas.
GRANT ALL ON jeton TO PUBLIC;


-- ===========================================================================
-- 1. Le propriétaire crée une invitation et reçoit un jeton
-- ===========================================================================
SELECT set_config('request.jwt.claims',
  '{"sub":"b0550000-0000-0000-0000-000000000001","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE r jsonb;
BEGIN
  r := public.create_org_invitation('06a10000-0000-0000-0000-00000000000a',
                                    'Collegue@Test.Local', 'manager');
  IF (r ->> 'token') IS NULL OR length(r ->> 'token') <> 64 THEN
    RAISE EXCEPTION 'ECHEC 1 : jeton absent ou de mauvaise longueur (%)', r ->> 'token';
  END IF;
  IF (r ->> 'email') <> 'collegue@test.local' THEN
    RAISE EXCEPTION 'ECHEC 1 : e-mail non normalisé (%)', r ->> 'email';
  END IF;
  INSERT INTO jeton VALUES (r ->> 'token');
  RAISE NOTICE 'OK 1 — invitation créée, jeton de 64 caractères, e-mail normalisé';
END $$;


-- ===========================================================================
-- 2. Réinviter la même adresse régénère le jeton sans créer de doublon
-- ===========================================================================
DO $$
DECLARE r jsonb; ancien text; n integer;
BEGIN
  SELECT t INTO ancien FROM jeton LIMIT 1;
  r := public.create_org_invitation('06a10000-0000-0000-0000-00000000000a',
                                    'collegue@test.local', 'manager');
  IF (r ->> 'token') = ancien THEN
    RAISE EXCEPTION 'ECHEC 2 : le jeton n''a pas été régénéré';
  END IF;

  SET LOCAL role postgres;
  SELECT count(*) INTO n FROM public.organization_members
   WHERE organization_id = '06a10000-0000-0000-0000-00000000000a'
     AND lower(email) = 'collegue@test.local';
  IF n <> 1 THEN
    RAISE EXCEPTION 'ECHEC 2 : % lignes pour la même adresse, attendu 1', n;
  END IF;

  DELETE FROM jeton;
  INSERT INTO jeton VALUES (r ->> 'token');
  RAISE NOTICE 'OK 2 — réinviter régénère le jeton sans doublon';
END $$;


-- ===========================================================================
-- 3. peek : lisible sans connexion, sans divulguer l'adresse complète
-- ===========================================================================
SET LOCAL role postgres;
SELECT set_config('request.jwt.claims', '', true);
SET LOCAL role anon;

DO $$
DECLARE r jsonb; tok text;
BEGIN
  SET LOCAL role postgres; SELECT t INTO tok FROM jeton LIMIT 1; SET LOCAL role anon;
  r := public.peek_org_invitation(tok);
  IF NOT (r ->> 'valid')::boolean THEN
    RAISE EXCEPTION 'ECHEC 3 : invitation vue comme invalide (%)', r ->> 'reason';
  END IF;
  IF (r ->> 'organization_name') <> 'Acme' THEN
    RAISE EXCEPTION 'ECHEC 3 : organisation = %', r ->> 'organization_name';
  END IF;
  IF r ->> 'email_hint' LIKE '%collegue%' THEN
    RAISE EXCEPTION 'ECHEC 3 : l''adresse complète fuite (%)', r ->> 'email_hint';
  END IF;
  IF (r ->> 'email_hint') <> 'c***@test.local' THEN
    RAISE EXCEPTION 'ECHEC 3 : masque inattendu (%)', r ->> 'email_hint';
  END IF;
  RAISE NOTICE 'OK 3 — peek anonyme : org=%, indice=%',
    r ->> 'organization_name', r ->> 'email_hint';
END $$;

DO $$
DECLARE r jsonb;
BEGIN
  r := public.peek_org_invitation('jeton_invente_qui_n_existe_pas');
  IF (r ->> 'valid')::boolean THEN
    RAISE EXCEPTION 'ECHEC 3 : un jeton inventé est accepté';
  END IF;
  RAISE NOTICE 'OK 3b — un jeton inventé est rejeté (%)', r ->> 'reason';
END $$;


-- ===========================================================================
-- 4. Le lien seul ne suffit pas : mauvaise adresse = refus
-- ===========================================================================
SET LOCAL role postgres;
SELECT set_config('request.jwt.claims',
  '{"sub":"bad00000-0000-0000-0000-000000000003","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE r jsonb; tok text; n integer;
BEGIN
  SET LOCAL role postgres; SELECT t INTO tok FROM jeton LIMIT 1;
  PERFORM set_config('request.jwt.claims',
    '{"sub":"bad00000-0000-0000-0000-000000000003","role":"authenticated"}', true);
  SET LOCAL role authenticated;

  r := public.accept_org_invitation(tok);
  IF (r ->> 'ok')::boolean THEN
    RAISE EXCEPTION 'ECHEC 4 : le pirate a rejoint l''organisation avec le lien volé';
  END IF;
  IF (r ->> 'reason') <> 'EMAIL_MISMATCH' THEN
    RAISE EXCEPTION 'ECHEC 4 : motif inattendu (%)', r ->> 'reason';
  END IF;

  SET LOCAL role postgres;
  SELECT count(*) INTO n FROM public.organization_members
   WHERE organization_id = '06a10000-0000-0000-0000-00000000000a'
     AND user_id = 'bad00000-0000-0000-0000-000000000003';
  IF n <> 0 THEN RAISE EXCEPTION 'ECHEC 4 : le pirate est entré'; END IF;

  RAISE NOTICE 'OK 4 — lien volé + mauvaise adresse = refus (EMAIL_MISMATCH)';
END $$;


-- ===========================================================================
-- 5. Bonne adresse mais non confirmée = refus
-- ===========================================================================
DO $$
DECLARE r jsonb; tok text;
BEGIN
  SET LOCAL role postgres;
  SELECT t INTO tok FROM jeton LIMIT 1;
  UPDATE public.organization_members SET email = 'pasconfirme@test.local'
   WHERE invite_token = tok;
  PERFORM set_config('request.jwt.claims',
    '{"sub":"4e130000-0000-0000-0000-000000000004","role":"authenticated"}', true);
  SET LOCAL role authenticated;

  r := public.accept_org_invitation(tok);
  IF (r ->> 'ok')::boolean THEN
    RAISE EXCEPTION 'ECHEC 5 : un e-mail non confirmé a été accepté';
  END IF;
  IF (r ->> 'reason') <> 'EMAIL_NOT_CONFIRMED' THEN
    RAISE EXCEPTION 'ECHEC 5 : motif inattendu (%)', r ->> 'reason';
  END IF;

  SET LOCAL role postgres;
  UPDATE public.organization_members SET email = 'collegue@test.local'
   WHERE invite_token = tok;
  RAISE NOTICE 'OK 5 — e-mail non confirmé refusé';
END $$;


-- ===========================================================================
-- 6. Le bon destinataire entre — et le jeton ne resert pas
-- ===========================================================================
DO $$
DECLARE r jsonb; tok text; st text; rle text;
BEGIN
  SET LOCAL role postgres;
  SELECT t INTO tok FROM jeton LIMIT 1;
  PERFORM set_config('request.jwt.claims',
    '{"sub":"c01e0000-0000-0000-0000-000000000002","role":"authenticated"}', true);
  SET LOCAL role authenticated;

  r := public.accept_org_invitation(tok);
  IF NOT (r ->> 'ok')::boolean THEN
    RAISE EXCEPTION 'ECHEC 6 : le destinataire légitime a été refusé (%)', r ->> 'reason';
  END IF;

  SET LOCAL role postgres;
  SELECT status::text, role::text INTO st, rle FROM public.organization_members
   WHERE organization_id = '06a10000-0000-0000-0000-00000000000a'
     AND user_id = 'c01e0000-0000-0000-0000-000000000002';
  IF st <> 'active' OR rle <> 'manager' THEN
    RAISE EXCEPTION 'ECHEC 6 : statut=% rôle=%', st, rle;
  END IF;
  RAISE NOTICE 'OK 6 — le destinataire légitime rejoint (statut=%, rôle=%)', st, rle;

  -- Rejouer le même lien
  PERFORM set_config('request.jwt.claims',
    '{"sub":"c01e0000-0000-0000-0000-000000000002","role":"authenticated"}', true);
  SET LOCAL role authenticated;
  r := public.accept_org_invitation(tok);
  IF (r ->> 'ok')::boolean THEN
    RAISE EXCEPTION 'ECHEC 6 : le jeton a servi deux fois';
  END IF;
  RAISE NOTICE 'OK 6b — le jeton est à usage unique (%)', r ->> 'reason';
END $$;


-- ===========================================================================
-- 7. Une invitation expirée est refusée
-- ===========================================================================
DO $$
DECLARE r jsonb; tok text;
BEGIN
  SET LOCAL role postgres;
  PERFORM set_config('request.jwt.claims',
    '{"sub":"b0550000-0000-0000-0000-000000000001","role":"authenticated"}', true);
  SET LOCAL role authenticated;
  r := public.create_org_invitation('06a10000-0000-0000-0000-00000000000a',
                                    'expire@test.local', 'member');
  tok := r ->> 'token';

  SET LOCAL role postgres;
  UPDATE public.organization_members
     SET invite_expires_at = now() - interval '1 day'
   WHERE invite_token = tok;

  r := public.peek_org_invitation(tok);
  IF (r ->> 'valid')::boolean THEN
    RAISE EXCEPTION 'ECHEC 7 : une invitation expirée est vue comme valide';
  END IF;
  IF (r ->> 'reason') <> 'EXPIRED' THEN
    RAISE EXCEPTION 'ECHEC 7 : motif = %', r ->> 'reason';
  END IF;
  RAISE NOTICE 'OK 7 — invitation expirée refusée';
END $$;


-- ===========================================================================
-- 8. Révocation : le lien meurt et le siège se libère
-- ===========================================================================
DO $$
DECLARE r jsonb; tok text; v_id uuid; n integer;
BEGIN
  SET LOCAL role postgres;
  PERFORM set_config('request.jwt.claims',
    '{"sub":"b0550000-0000-0000-0000-000000000001","role":"authenticated"}', true);
  SET LOCAL role authenticated;
  r := public.create_org_invitation('06a10000-0000-0000-0000-00000000000a',
                                    'aannuler@test.local', 'member');
  tok  := r ->> 'token';
  v_id := (r ->> 'id')::uuid;

  IF NOT public.revoke_org_invitation(v_id) THEN
    RAISE EXCEPTION 'ECHEC 8 : la révocation n''a rien fait';
  END IF;

  r := public.peek_org_invitation(tok);
  IF (r ->> 'valid')::boolean THEN
    RAISE EXCEPTION 'ECHEC 8 : le lien révoqué fonctionne encore';
  END IF;

  SET LOCAL role postgres;
  SELECT count(*) INTO n FROM public.organization_members
   WHERE organization_id = '06a10000-0000-0000-0000-00000000000a'
     AND lower(email) = 'aannuler@test.local' AND status <> 'removed';
  IF n <> 0 THEN RAISE EXCEPTION 'ECHEC 8 : le siège n''est pas libéré'; END IF;

  RAISE NOTICE 'OK 8 — révocation : lien mort et siège libéré';
END $$;


-- ===========================================================================
-- 9. Un membre simple ne peut pas inviter
-- ===========================================================================
SELECT set_config('request.jwt.claims',
  '{"sub":"c01e0000-0000-0000-0000-000000000002","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE bloque boolean := false;
BEGIN
  BEGIN
    PERFORM public.create_org_invitation('06a10000-0000-0000-0000-00000000000a',
                                         'quelquun@test.local', 'member');
  EXCEPTION WHEN others THEN bloque := true;
  END;
  IF NOT bloque THEN
    RAISE EXCEPTION 'ECHEC 9 : un manager a pu inviter (admin requis)';
  END IF;
  RAISE NOTICE 'OK 9 — inviter exige le rôle admin';
END $$;


-- ===========================================================================
-- 10. claim_org_invitations() n'accorde plus aucune adhésion
-- ===========================================================================
SET LOCAL role postgres;
INSERT INTO public.organization_members (organization_id, email, role, status)
VALUES ('06a10000-0000-0000-0000-00000000000a', 'pirate@test.local', 'admin', 'invited');

SELECT set_config('request.jwt.claims',
  '{"sub":"bad00000-0000-0000-0000-000000000003","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE n integer; adhesions integer;
BEGIN
  n := public.claim_org_invitations();
  IF n <> 0 THEN
    RAISE EXCEPTION 'ECHEC 10 : claim a accordé % adhésion(s)', n;
  END IF;

  SET LOCAL role postgres;
  SELECT count(*) INTO adhesions FROM public.organization_members
   WHERE user_id = 'bad00000-0000-0000-0000-000000000003' AND status = 'active';
  IF adhesions <> 0 THEN
    RAISE EXCEPTION 'ECHEC 10 : entrée par simple correspondance d''e-mail';
  END IF;
  RAISE NOTICE 'OK 10 — plus d''adhésion automatique par e-mail : le jeton est obligatoire';
END $$;

ROLLBACK;
