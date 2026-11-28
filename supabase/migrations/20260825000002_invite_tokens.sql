-- =============================================================================
-- OmniAgenda — Phase 1b : invitations par lien signé
--
-- LE PROBLÈME
-- Aujourd'hui une invitation est une ligne organization_members portant un
-- e-mail. Quiconque s'inscrit avec cet e-mail entre dans l'organisation au
-- premier chargement de page, via claim_org_invitations().
--
-- Comme aucun e-mail ne part réellement (email_outbox n'est vidée par personne),
-- l'invitation n'est protégée que par le secret de l'adresse — c'est-à-dire par
-- rien. Une adresse professionnelle se devine.
--
-- LA CORRECTION
-- Chaque invitation reçoit un jeton aléatoire de 32 octets. Seul le porteur du
-- lien peut rejoindre l'organisation. Le jeton expire, peut être révoqué, et
-- n'est utilisable qu'une fois.
--
-- Effet de bord utile : le lien se copie et se transmet à la main (WhatsApp,
-- SMS, Slack) tant que l'envoi d'e-mails n'est pas branché. La fonctionnalité
-- redevient utilisable immédiatement, sans attendre la Phase 4.
--
-- CE QUI RESTE VRAI
-- L'e-mail reste enregistré et reste vérifié à l'acceptation : le lien seul ne
-- suffit pas, il faut aussi être connecté avec la bonne adresse, confirmée.
-- Le lien qui fuite ne donne donc rien à qui n'a pas la boîte mail.
-- =============================================================================


-- 1. Colonnes de jeton ---------------------------------------------------------
-- Le jeton est stocké EN CLAIR car il doit pouvoir être réaffiché au
-- propriétaire (c'est tout l'intérêt : il le recopie et l'envoie lui-même).
-- Il n'est lisible que par les gestionnaires de l'organisation — voir la
-- politique RLS existante sur organization_members — et il expire.

ALTER TABLE public.organization_members
  ADD COLUMN IF NOT EXISTS invite_token      text,
  ADD COLUMN IF NOT EXISTS invite_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS invite_revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS invite_accepted_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS org_members_invite_token_unique
  ON public.organization_members (invite_token)
  WHERE invite_token IS NOT NULL;

COMMENT ON COLUMN public.organization_members.invite_token IS
  'Jeton du lien d''invitation. Lisible uniquement par les gestionnaires de '
  'l''organisation, à usage unique, expirable et révocable.';


-- 2. Durée de validité ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.invite_validity_days()
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 7 $$;


-- 3. Créer une invitation ------------------------------------------------------
-- Remplace l'INSERT direct de inviteMember(). Renvoie le jeton, que
-- l'interface transforme en lien partageable.
--
-- Réinviter une adresse déjà invitée ne crée PAS de doublon : le jeton est
-- régénéré et l'horloge repart. C'est le comportement attendu quand quelqu'un
-- reclique « inviter » parce que le premier lien s'est perdu.

CREATE OR REPLACE FUNCTION public.create_org_invitation(
  _org uuid, _email text, _role text DEFAULT 'member'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_token   text;
  v_expires timestamptz;
  v_norm    text := lower(btrim(_email));
  v_id      uuid;
BEGIN
  IF NOT public.has_org_min_role(_org, auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  IF _role = 'owner' THEN
    RAISE EXCEPTION 'INVALID_ROLE: le rôle owner ne se transmet pas par invitation';
  END IF;

  IF v_norm !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'INVALID_EMAIL';
  END IF;

  -- Déjà membre à part entière : rien à inviter.
  IF EXISTS (
    SELECT 1 FROM public.organization_members m
     JOIN auth.users u ON u.id = m.user_id
    WHERE m.organization_id = _org
      AND lower(u.email) = v_norm
      AND m.status = 'active'
  ) THEN
    RAISE EXCEPTION 'ALREADY_MEMBER';
  END IF;

  -- pgcrypto vit dans le schéma `extensions` sur Supabase, mais dans `public`
  -- sur une base Postgres nue. On résout la fonction au moment de l'appel
  -- plutôt que de coder le schéma en dur, sinon la migration ne rejoue pas
  -- ailleurs que sur Supabase.
  EXECUTE 'SELECT encode(gen_random_bytes(32), ''hex'')' INTO v_token;
  v_expires := now() + make_interval(days => public.invite_validity_days());

  -- Le trigger de sièges s'applique à l'INSERT comme à la réactivation.
  INSERT INTO public.organization_members
    (organization_id, email, role, status, invited_by, invited_at,
     invite_token, invite_expires_at)
  VALUES
    (_org, v_norm, _role::public.org_role, 'invited', auth.uid(), now(),
     v_token, v_expires)
  ON CONFLICT (organization_id, lower(email))
    WHERE user_id IS NULL AND status <> 'removed'
  DO UPDATE SET
    role               = EXCLUDED.role,
    invite_token       = EXCLUDED.invite_token,
    invite_expires_at  = EXCLUDED.invite_expires_at,
    invite_revoked_at  = NULL,
    invited_by         = EXCLUDED.invited_by,
    invited_at         = now(),
    updated_at         = now()
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'id',         v_id,
    'email',      v_norm,
    'role',       _role,
    'token',      v_token,
    'expires_at', v_expires
  );
END $$;


-- 4. Lire une invitation depuis son jeton (avant connexion) -------------------
-- Volontairement appelable par `anon` : la page d'invitation doit pouvoir
-- afficher « Vous êtes invité à rejoindre Acme » avant que la personne ne se
-- connecte. Ne divulgue que le nom de l'organisation, le rôle proposé, et
-- l'adresse MASQUÉE — jamais l'adresse complète, qui serait une fuite.

CREATE OR REPLACE FUNCTION public.peek_org_invitation(_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE m record; o record;
BEGIN
  SELECT * INTO m FROM public.organization_members
   WHERE invite_token = _token LIMIT 1;

  IF m IS NULL THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'NOT_FOUND');
  END IF;
  IF m.invite_revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'REVOKED');
  END IF;
  IF m.invite_accepted_at IS NOT NULL OR m.user_id IS NOT NULL THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'ALREADY_USED');
  END IF;
  IF m.invite_expires_at IS NOT NULL AND m.invite_expires_at <= now() THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'EXPIRED');
  END IF;

  SELECT * INTO o FROM public.organizations WHERE id = m.organization_id;

  RETURN jsonb_build_object(
    'valid',             true,
    'organization_name', o.name,
    'role',              m.role,
    -- j***@example.com : assez pour reconnaître sa propre adresse, pas assez
    -- pour la découvrir.
    'email_hint',        left(m.email, 1) || '***@' || split_part(m.email, '@', 2),
    'expires_at',        m.invite_expires_at
  );
END $$;


-- 5. Accepter -----------------------------------------------------------------
-- Trois conditions cumulatives : porter le lien, être connecté, et que
-- l'adresse du compte corresponde ET soit confirmée. Le lien seul ne suffit
-- jamais.

CREATE OR REPLACE FUNCTION public.accept_org_invitation(_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid  uuid := auth.uid();
  mail text;
  m    record;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_SIGNED_IN');
  END IF;

  SELECT lower(u.email) INTO mail
    FROM auth.users u
   WHERE u.id = uid AND u.email_confirmed_at IS NOT NULL;

  IF mail IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'EMAIL_NOT_CONFIRMED');
  END IF;

  SELECT * INTO m FROM public.organization_members
   WHERE invite_token = _token
   FOR UPDATE;

  IF m IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'NOT_FOUND');
  END IF;
  IF m.invite_revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'REVOKED');
  END IF;
  IF m.invite_accepted_at IS NOT NULL OR m.user_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'ALREADY_USED');
  END IF;
  IF m.invite_expires_at IS NOT NULL AND m.invite_expires_at <= now() THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'EXPIRED');
  END IF;
  IF lower(m.email) <> mail THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'EMAIL_MISMATCH');
  END IF;

  UPDATE public.organization_members
     SET user_id            = uid,
         status             = 'active',
         joined_at          = COALESCE(joined_at, now()),
         invite_accepted_at = now(),
         invite_token       = NULL,          -- usage unique
         updated_at         = now()
   WHERE id = m.id;

  RETURN jsonb_build_object('ok', true, 'organization_id', m.organization_id);
END $$;


-- 6. Révoquer ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revoke_org_invitation(_member_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE m record;
BEGIN
  SELECT * INTO m FROM public.organization_members WHERE id = _member_id;
  IF m IS NULL THEN RETURN false; END IF;

  IF NOT public.has_org_min_role(m.organization_id, auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  UPDATE public.organization_members
     SET invite_revoked_at = now(),
         invite_token      = NULL,
         status            = 'removed',      -- libère le siège
         updated_at        = now()
   WHERE id = _member_id AND user_id IS NULL;

  RETURN FOUND;
END $$;


-- 7. claim_org_invitations() ne doit plus rien accorder ------------------------
-- C'était le chemin d'entrée automatique par simple correspondance d'e-mail.
-- Il est neutralisé pour organization_members : rejoindre une organisation
-- passe désormais UNIQUEMENT par accept_org_invitation(token).
--
-- Les deux autres rattachements (team_members, agenda_permissions) sont
-- conservés : ils ne créent pas d'accès par eux-mêmes, ils relient des lignes
-- à un compte une fois l'adhésion déjà acquise.

CREATE OR REPLACE FUNCTION public.claim_org_invitations()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid  uuid := auth.uid();
  mail text;
BEGIN
  IF uid IS NULL THEN RETURN 0; END IF;

  SELECT lower(u.email) INTO mail
    FROM auth.users u
   WHERE u.id = uid AND u.email_confirmed_at IS NOT NULL;

  IF mail IS NULL THEN RETURN 0; END IF;

  -- Rattachements sans effet sur l'appartenance à l'organisation.
  UPDATE public.team_members tm SET user_id = uid
   WHERE tm.user_id IS NULL
     AND lower(tm.email) = mail
     AND EXISTS (
       SELECT 1 FROM public.team_members t2
        JOIN public.teams te ON te.id = t2.team_id
        JOIN public.organization_members om ON om.organization_id = te.organization_id
       WHERE t2.id = tm.id AND om.user_id = uid AND om.status = 'active');

  UPDATE public.agenda_permissions p SET user_id = uid
   WHERE p.user_id IS NULL
     AND lower(p.email) = mail
     AND EXISTS (
       SELECT 1 FROM public.agendas a
        JOIN public.organization_members om ON om.organization_id = a.organization_id
       WHERE a.id = p.agenda_id AND om.user_id = uid AND om.status = 'active');

  -- Toujours 0 : plus aucune adhésion n'est accordée ici.
  RETURN 0;
END $$;


-- 8. Droits --------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.create_org_invitation(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.accept_org_invitation(text)             FROM PUBLIC;
REVOKE ALL ON FUNCTION public.revoke_org_invitation(uuid)             FROM PUBLIC;
REVOKE ALL ON FUNCTION public.peek_org_invitation(text)               FROM PUBLIC;
REVOKE ALL ON FUNCTION public.invite_validity_days()                  FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_org_invitation(uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.accept_org_invitation(text)             TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.revoke_org_invitation(uuid)             TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.invite_validity_days()                  TO authenticated, service_role;
-- anon inclus : la page d'invitation s'affiche avant connexion.
GRANT EXECUTE ON FUNCTION public.peek_org_invitation(text)               TO anon, authenticated, service_role;

SELECT public.assert_rls_everywhere();

NOTIFY pgrst, 'reload schema';
