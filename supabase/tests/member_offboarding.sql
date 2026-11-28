-- =============================================================================
-- Suite de vérification — retrait d'un membre
-- =============================================================================
BEGIN;
SET LOCAL role postgres;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  ('0117e000-0000-0000-0000-000000000001', 'patron@test.local',  now()),
  ('b0b00000-0000-0000-0000-000000000002', 'bob@test.local',     now()),
  ('a71ce000-0000-0000-0000-000000000003', 'alice@test.local',   now());

DELETE FROM public.agendas WHERE user_id IN (
  '0117e000-0000-0000-0000-000000000001',
  'b0b00000-0000-0000-0000-000000000002',
  'a71ce000-0000-0000-0000-000000000003');

INSERT INTO public.organizations (id, owner_id, name, slug)
VALUES ('0e900000-0000-0000-0000-00000000000a',
        '0117e000-0000-0000-0000-000000000001', 'Acme', 'acme');

INSERT INTO public.subscriptions (user_id, plan, status)
VALUES ('0117e000-0000-0000-0000-000000000001', 'business', 'active')
ON CONFLICT (user_id) DO UPDATE SET plan = 'business', status = 'active';

INSERT INTO public.organization_members (id, organization_id, user_id, role, status) VALUES
  ('11100000-0000-0000-0000-0000000000a1', '0e900000-0000-0000-0000-00000000000a',
   '0117e000-0000-0000-0000-000000000001', 'owner',  'active'),
  ('11100000-0000-0000-0000-0000000000a2', '0e900000-0000-0000-0000-00000000000a',
   'b0b00000-0000-0000-0000-000000000002', 'member', 'active'),
  ('11100000-0000-0000-0000-0000000000a3', '0e900000-0000-0000-0000-00000000000a',
   'a71ce000-0000-0000-0000-000000000003', 'admin',  'active');

-- Agenda partagé, tâche assignée à Bob, grant explicite, appartenance à une équipe.
INSERT INTO public.agendas (id, user_id, organization_id, name, color)
VALUES ('a6e10000-0000-0000-0000-0000000000b1',
        '0117e000-0000-0000-0000-000000000001',
        '0e900000-0000-0000-0000-00000000000a', 'Agenda equipe', '#8b5cf6');

INSERT INTO public.events (id, user_id, agenda_id, organization_id, title, date, type, assigned_to)
VALUES ('e5e10000-0000-0000-0000-0000000000c1',
        '0117e000-0000-0000-0000-000000000001',
        'a6e10000-0000-0000-0000-0000000000b1',
        '0e900000-0000-0000-0000-00000000000a',
        'Tache de Bob', CURRENT_DATE, 'task',
        'b0b00000-0000-0000-0000-000000000002');

INSERT INTO public.agenda_permissions (organization_id, agenda_id, user_id, permissions)
VALUES ('0e900000-0000-0000-0000-00000000000a',
        'a6e10000-0000-0000-0000-0000000000b1',
        'b0b00000-0000-0000-0000-000000000002', ARRAY['events.view','events.edit']);

INSERT INTO public.teams (id, organization_id, name)
VALUES ('7ea70000-0000-0000-0000-0000000000d1',
        '0e900000-0000-0000-0000-00000000000a', 'Sales');

INSERT INTO public.team_members (organization_id, team_id, member_id, user_id, role)
VALUES ('0e900000-0000-0000-0000-00000000000a',
        '7ea70000-0000-0000-0000-0000000000d1',
        '11100000-0000-0000-0000-0000000000a2',
        'b0b00000-0000-0000-0000-000000000002', 'employee');


-- ===========================================================================
-- 1. Avant retrait, Bob lit bien sa tâche
-- ===========================================================================
SELECT set_config('request.jwt.claims',
  '{"sub":"b0b00000-0000-0000-0000-000000000002","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.events
   WHERE id = 'e5e10000-0000-0000-0000-0000000000c1';
  IF n <> 1 THEN
    RAISE EXCEPTION 'ECHEC 1 : Bob ne voit pas sa tâche AVANT retrait (régression)';
  END IF;
  RAISE NOTICE 'OK 1 — avant retrait, Bob lit bien sa tâche assignée';
END $$;


-- ===========================================================================
-- 2. L'aperçu annonce exactement ce qui va être touché
-- ===========================================================================
SET LOCAL role postgres;
SELECT set_config('request.jwt.claims',
  '{"sub":"0117e000-0000-0000-0000-000000000001","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE r jsonb;
BEGIN
  r := public.preview_member_removal('0e900000-0000-0000-0000-00000000000a',
                                     '11100000-0000-0000-0000-0000000000a2');
  IF NOT (r ->> 'found')::boolean THEN RAISE EXCEPTION 'ECHEC 2 : membre introuvable'; END IF;
  IF (r ->> 'assigned_events')::int <> 1 THEN
    RAISE EXCEPTION 'ECHEC 2 : % tâches annoncées, attendu 1', r ->> 'assigned_events';
  END IF;
  IF (r ->> 'agenda_grants')::int <> 1 THEN
    RAISE EXCEPTION 'ECHEC 2 : % accès annoncés, attendu 1', r ->> 'agenda_grants';
  END IF;
  IF (r ->> 'teams')::int <> 1 THEN
    RAISE EXCEPTION 'ECHEC 2 : % équipes annoncées, attendu 1', r ->> 'teams';
  END IF;
  RAISE NOTICE 'OK 2 — aperçu : % tâche(s), % accès, % équipe(s)',
    r ->> 'assigned_events', r ->> 'agenda_grants', r ->> 'teams';
END $$;


-- ===========================================================================
-- 3. Le retrait nettoie tout
-- ===========================================================================
DO $$
DECLARE r jsonb;
BEGIN
  r := public.remove_org_member('0e900000-0000-0000-0000-00000000000a',
                                '11100000-0000-0000-0000-0000000000a2');
  IF NOT (r ->> 'ok')::boolean THEN
    RAISE EXCEPTION 'ECHEC 3 : retrait refusé (%)', r ->> 'reason';
  END IF;
  IF (r ->> 'events_unassigned')::int <> 1 THEN
    RAISE EXCEPTION 'ECHEC 3 : % désassignations, attendu 1', r ->> 'events_unassigned';
  END IF;
  RAISE NOTICE 'OK 3 — retrait : % tâche(s) désassignée(s), % accès révoqué(s), % équipe(s) quittée(s)',
    r ->> 'events_unassigned', r ->> 'grants_revoked', r ->> 'teams_left';
END $$;


-- ===========================================================================
-- 4. LA FUITE : Bob ne doit plus rien lire
-- ===========================================================================
SET LOCAL role postgres;
SELECT set_config('request.jwt.claims',
  '{"sub":"b0b00000-0000-0000-0000-000000000002","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.events
   WHERE organization_id = '0e900000-0000-0000-0000-00000000000a';
  IF n <> 0 THEN
    RAISE EXCEPTION 'ECHEC 4 : une personne retirée lit encore % événement(s)', n;
  END IF;

  SELECT count(*) INTO n FROM public.agendas
   WHERE organization_id = '0e900000-0000-0000-0000-00000000000a';
  IF n <> 0 THEN
    RAISE EXCEPTION 'ECHEC 4 : une personne retirée lit encore % agenda(s)', n;
  END IF;

  IF public.has_agenda_perm('a6e10000-0000-0000-0000-0000000000b1',
                            'b0b00000-0000-0000-0000-000000000002', 'events.view') THEN
    RAISE EXCEPTION 'ECHEC 4 : le grant par agenda survit au retrait';
  END IF;
  RAISE NOTICE 'OK 4 — après retrait : aucun événement, aucun agenda, aucun grant';
END $$;


-- ===========================================================================
-- 5. La tâche existe toujours pour l'équipe — on désassigne, on ne détruit pas
-- ===========================================================================
SET LOCAL role postgres;
DO $$
DECLARE n integer; a uuid;
BEGIN
  SELECT count(*) INTO n FROM public.events
   WHERE id = 'e5e10000-0000-0000-0000-0000000000c1';
  SELECT assigned_to INTO a FROM public.events
   WHERE id = 'e5e10000-0000-0000-0000-0000000000c1';
  IF n <> 1 THEN RAISE EXCEPTION 'ECHEC 5 : la tâche a été supprimée'; END IF;
  IF a IS NOT NULL THEN RAISE EXCEPTION 'ECHEC 5 : la tâche est encore assignée'; END IF;
  RAISE NOTICE 'OK 5 — la tâche reste à l''organisation, simplement désassignée';
END $$;


-- ===========================================================================
-- 6. Le propriétaire ne peut pas être retiré
-- ===========================================================================
SELECT set_config('request.jwt.claims',
  '{"sub":"a71ce000-0000-0000-0000-000000000003","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE r jsonb;
BEGIN
  r := public.remove_org_member('0e900000-0000-0000-0000-00000000000a',
                                '11100000-0000-0000-0000-0000000000a1');
  IF (r ->> 'ok')::boolean THEN
    RAISE EXCEPTION 'ECHEC 6 : un admin a retiré le propriétaire';
  END IF;
  IF (r ->> 'reason') <> 'CANNOT_REMOVE_OWNER' THEN
    RAISE EXCEPTION 'ECHEC 6 : motif = %', r ->> 'reason';
  END IF;
  RAISE NOTICE 'OK 6 — le propriétaire est protégé (%)', r ->> 'reason';
END $$;


-- ===========================================================================
-- 7. On ne se retire pas soi-même par ce chemin
-- ===========================================================================
DO $$
DECLARE r jsonb;
BEGIN
  r := public.remove_org_member('0e900000-0000-0000-0000-00000000000a',
                                '11100000-0000-0000-0000-0000000000a3');
  IF (r ->> 'ok')::boolean THEN
    RAISE EXCEPTION 'ECHEC 7 : un admin s''est retiré lui-même';
  END IF;
  IF (r ->> 'reason') <> 'CANNOT_REMOVE_SELF' THEN
    RAISE EXCEPTION 'ECHEC 7 : motif = %', r ->> 'reason';
  END IF;
  RAISE NOTICE 'OK 7 — retrait de soi-même refusé (%)', r ->> 'reason';
END $$;


-- ===========================================================================
-- 8. Un simple membre ne peut retirer personne
-- ===========================================================================
SET LOCAL role postgres;
INSERT INTO public.organization_members (id, organization_id, user_id, role, status)
VALUES ('11100000-0000-0000-0000-0000000000a4', '0e900000-0000-0000-0000-00000000000a',
        'b0b00000-0000-0000-0000-000000000002', 'member', 'active');

SELECT set_config('request.jwt.claims',
  '{"sub":"b0b00000-0000-0000-0000-000000000002","role":"authenticated"}', true);
SET LOCAL role authenticated;

DO $$
DECLARE bloque boolean := false;
BEGIN
  BEGIN
    PERFORM public.remove_org_member('0e900000-0000-0000-0000-00000000000a',
                                     '11100000-0000-0000-0000-0000000000a3');
  EXCEPTION WHEN others THEN bloque := true;
  END;
  IF NOT bloque THEN
    RAISE EXCEPTION 'ECHEC 8 : un simple membre a retiré un admin';
  END IF;
  RAISE NOTICE 'OK 8 — un simple membre ne retire personne';
END $$;


-- ===========================================================================
-- 9. Le siège est bien libéré
-- ===========================================================================
SET LOCAL role postgres;
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.organization_members
   WHERE organization_id = '0e900000-0000-0000-0000-00000000000a'
     AND id = '11100000-0000-0000-0000-0000000000a2';
  IF n <> 0 THEN RAISE EXCEPTION 'ECHEC 9 : la ligne d''appartenance existe encore'; END IF;
  RAISE NOTICE 'OK 9 — la ligne est supprimée, le siège est rendu';
END $$;

ROLLBACK;
