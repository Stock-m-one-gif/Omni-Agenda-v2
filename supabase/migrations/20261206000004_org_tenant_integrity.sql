-- Enforce membership and tenant boundaries at the database, not only in the UI.
-- Repair existing owner memberships without promoting anyone else.
UPDATE public.organization_members m SET role = 'member'
FROM public.organizations o WHERE o.id = m.organization_id
AND m.role = 'owner' AND m.user_id IS DISTINCT FROM o.owner_id;

INSERT INTO public.organization_members (organization_id,user_id,role,status,joined_at)
SELECT id,owner_id,'owner','active',now() FROM public.organizations
ON CONFLICT (organization_id,user_id) DO UPDATE SET role='owner',status='active',joined_at=COALESCE(organization_members.joined_at,now());

CREATE OR REPLACE FUNCTION public.org_role_of(_org uuid, _user uuid)
RETURNS public.org_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
 SELECT CASE WHEN o.owner_id = _user THEN 'owner'::public.org_role
             WHEN m.role = 'owner' THEN 'member'::public.org_role ELSE m.role END
 FROM public.organizations o
 LEFT JOIN public.organization_members m ON m.organization_id=o.id AND m.user_id=_user AND m.status='active'
 WHERE o.id=_org AND (o.owner_id=_user OR m.id IS NOT NULL)
$$;

CREATE FUNCTION public.bootstrap_org_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 INSERT INTO public.organization_members(organization_id,user_id,role,status,joined_at)
 VALUES (NEW.id,NEW.owner_id,'owner','active',now());
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bootstrap_org_owner() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER org_bootstrap_owner AFTER INSERT ON public.organizations
FOR EACH ROW EXECUTE FUNCTION public.bootstrap_org_owner();

-- Invitations and removals must use their audited RPCs. No direct mutation of
-- identity, invitation secrets, membership status, or owner role by clients.
DROP POLICY IF EXISTS "org admins add members" ON public.organization_members;
DROP POLICY IF EXISTS "org admins remove members" ON public.organization_members;
DROP POLICY IF EXISTS "org admins update members" ON public.organization_members;
REVOKE ALL ON public.organization_members FROM PUBLIC, anon, authenticated;
GRANT SELECT (id,organization_id,user_id,email,role,status,invited_by,invited_at,joined_at,created_at,updated_at,invite_expires_at,invite_revoked_at,invite_accepted_at)
ON public.organization_members TO authenticated;
COMMENT ON COLUMN public.organization_members.invite_token IS 'Secret returned only by the authorized invitation RPC, never by roster queries.';
CREATE FUNCTION public.change_org_member_role(_org uuid,_member_id uuid,_role public.org_role)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE m public.organization_members; v_owner uuid;
BEGIN
 SELECT owner_id INTO v_owner FROM public.organizations WHERE id=_org FOR UPDATE;
 IF NOT public.has_org_min_role(_org,auth.uid(),'admin') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 SELECT * INTO m FROM public.organization_members WHERE id=_member_id AND organization_id=_org FOR UPDATE;
 IF NOT FOUND OR m.status='removed' THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 IF _role IS NULL OR _role='owner' OR m.user_id=v_owner OR m.role='owner' THEN RAISE EXCEPTION 'INVALID_ROLE'; END IF;
 UPDATE public.organization_members SET role=_role WHERE id=m.id;
END $$;
REVOKE ALL ON FUNCTION public.change_org_member_role(uuid,uuid,public.org_role) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.change_org_member_role(uuid,uuid,public.org_role) TO authenticated;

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

  IF _role IS NULL OR _role NOT IN ('admin','manager','member') THEN
    RAISE EXCEPTION 'INVALID_ROLE: le rôle owner ne se transmet pas par invitation';
  END IF;

  IF v_norm IS NULL OR v_norm !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'INVALID_EMAIL';
  END IF;

  -- Serialize invitation refresh and ownership changes for this organization.
  PERFORM 1 FROM public.organizations WHERE id=_org FOR UPDATE;
  IF NOT public.has_org_min_role(_org, auth.uid(), 'admin') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;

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
  UPDATE public.organization_members SET role=_role::public.org_role,
    invite_token=v_token,invite_expires_at=v_expires,invite_revoked_at=NULL,
    invited_by=auth.uid(),invited_at=now(),status='invited'
  WHERE organization_id=_org AND lower(email)=v_norm AND user_id IS NULL AND status='invited'
  RETURNING id INTO v_id;
  IF NOT FOUND THEN
    INSERT INTO public.organization_members (organization_id,email,role,status,invited_by,invited_at,invite_token,invite_expires_at)
    VALUES (_org,v_norm,_role::public.org_role,'invited',auth.uid(),now(),v_token,v_expires)
    RETURNING id INTO v_id;
  END IF;

  RETURN jsonb_build_object(
    'id',         v_id,
    'email',      v_norm,
    'role',       _role,
    'token',      v_token,
    'expires_at', v_expires
  );
END $$;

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
  IF m.invite_expires_at IS NULL OR m.invite_expires_at <= now() OR m.status <> 'invited' OR m.role = 'owner' THEN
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
  IF m.invite_expires_at IS NULL OR m.invite_expires_at <= now() OR m.status <> 'invited' OR m.role = 'owner' THEN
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

  IF NOT EXISTS (SELECT 1 FROM public.agendas a WHERE a.id=_agenda
      AND a.organization_id IS NOT NULL AND public.is_org_member(a.organization_id,_user)) THEN
    RETURN false;
  END IF;

  SELECT p.permissions INTO perms
    FROM public.agenda_permissions p
   WHERE p.agenda_id = _agenda AND p.user_id = _user
     AND p.organization_id = (SELECT organization_id FROM public.agendas WHERE id=_agenda)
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
                  WHERE p.agenda_id = _agenda AND p.user_id = _user AND p.organization_id=a.organization_id
                    AND public.perm_satisfied(p.permissions, _perm)))
         ))
  END
$$;

DROP POLICY IF EXISTS "assignees update their assigned entries" ON public.events;
CREATE POLICY "active assignees update their assigned entries" ON public.events
FOR UPDATE TO authenticated
USING (assigned_to=auth.uid() AND organization_id IS NOT NULL AND public.is_org_member(organization_id,auth.uid()))
WITH CHECK (assigned_to=auth.uid() AND organization_id IS NOT NULL AND public.is_org_member(organization_id,auth.uid()));

-- Guard the tenant boundary even for users with access to both tenants.
CREATE FUNCTION public.guard_agenda_tenant() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF current_user IN ('authenticated','anon') AND
    (NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.user_id IS DISTINCT FROM OLD.user_id)
 THEN RAISE EXCEPTION 'AGENDA_TENANT_IMMUTABLE'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER agenda_guard_tenant BEFORE UPDATE OF organization_id,user_id ON public.agendas
FOR EACH ROW EXECUTE FUNCTION public.guard_agenda_tenant();

CREATE FUNCTION public.guard_event_tenant() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF current_user IN ('authenticated','anon') AND
    (NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.user_id IS DISTINCT FROM OLD.user_id)
 THEN RAISE EXCEPTION 'EVENT_TENANT_IMMUTABLE'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER zz_event_guard_tenant BEFORE UPDATE ON public.events
FOR EACH ROW EXECUTE FUNCTION public.guard_event_tenant();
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

  IF agenda_org IS NULL AND NEW.user_id IS DISTINCT FROM agenda_owner THEN
    RAISE EXCEPTION 'EVENT_PERSONAL_AGENDA_OWNER_MISMATCH' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.unshare_agenda(_agenda uuid)
RETURNS public.agendas
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE uid uuid := auth.uid(); a public.agendas;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  SELECT * INTO a FROM public.agendas WHERE id = _agenda FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AGENDA_NOT_FOUND'; END IF;
  IF a.organization_id IS NULL THEN RETURN a; END IF;
  IF NOT (public.has_org_min_role(a.organization_id, uid, 'admin') OR public.is_platform_owner(uid)) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  IF a.user_id <> uid OR NOT public.is_org_member(a.organization_id,uid) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;
  DELETE FROM public.agenda_permissions WHERE agenda_id = _agenda;
  UPDATE public.agendas SET organization_id = NULL, is_shared = false
   WHERE id = _agenda RETURNING * INTO a;
  UPDATE public.events SET organization_id=NULL,user_id=a.user_id,
      assigned_to=NULL,assigned_by=NULL,assigned_at=NULL WHERE agenda_id=_agenda;
  RETURN a;
END $$;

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
  PERFORM 1 FROM public.organizations WHERE id=_org FOR UPDATE;
  IF NOT public.has_org_min_role(_org, auth.uid(), 'admin')
     AND NOT public.is_platform_owner(auth.uid()) THEN
    RAISE EXCEPTION 'NOT_AUTHORIZED';
  END IF;

  SELECT * INTO m
    FROM public.organization_members
   WHERE id = _member_id AND organization_id = _org FOR UPDATE;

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

-- Transfers operate ONLY on internal ownership, not payment methods or subscriptions.
-- A target must have sufficient already-paid capacity; no surprise charge.
CREATE FUNCTION public.eligible_ownership_targets(_org uuid)
RETURNS TABLE(member_id uuid,user_id uuid,email text,role text,joined_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT m.id,m.user_id,u.email,m.role::text,m.joined_at
 FROM public.organizations o JOIN public.organization_members m ON m.organization_id=o.id
 JOIN auth.users u ON u.id=m.user_id
 WHERE o.id=_org AND o.owner_id=auth.uid() AND m.user_id<>o.owner_id
 AND m.status='active' AND u.email_confirmed_at IS NOT NULL
 ORDER BY m.joined_at NULLS LAST,m.id
$$;

CREATE FUNCTION public.preview_ownership_transfer(_org uuid,_member_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.organizations; m public.organization_members; mail text; v_plan text; v_target_plan text; v_limit int; v_required int; v_members int;
BEGIN
 SELECT * INTO o FROM public.organizations WHERE id=_org;
 IF NOT FOUND OR o.owner_id IS DISTINCT FROM auth.uid() THEN
   RETURN jsonb_build_object('ok',false,'reason','NOT_AUTHORIZED');
 END IF;
 SELECT * INTO m FROM public.organization_members WHERE id=_member_id AND organization_id=_org;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','NOT_FOUND'); END IF;
 IF m.user_id IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','TARGET_NOT_REGISTERED'); END IF;
 IF m.user_id=o.owner_id THEN RETURN jsonb_build_object('ok',false,'reason','ALREADY_OWNER'); END IF;
 IF m.status<>'active' THEN RETURN jsonb_build_object('ok',false,'reason','TARGET_NOT_ACTIVE'); END IF;
 SELECT email INTO mail FROM auth.users WHERE id=m.user_id AND email_confirmed_at IS NOT NULL;
 IF mail IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','TARGET_EMAIL_UNCONFIRMED'); END IF;
 SELECT plan INTO v_plan FROM public.billing_seat_capacity(o.owner_id);
 SELECT plan,seat_limit INTO v_target_plan,v_limit FROM public.billing_seat_capacity(m.user_id);
 SELECT count(*)::int INTO v_members FROM public.organization_members WHERE organization_id=_org AND status IN ('active','invited');
 -- The new owner's current quota plus everyone moving except that owner.
 v_required := public.billing_seat_usage(m.user_id) + v_members - 1;
 IF v_target_plan NOT IN ('business','platform_owner') THEN
   RETURN jsonb_build_object('ok',false,'reason','TARGET_BUSINESS_REQUIRED');
 END IF;
 IF v_limit IS NOT NULL AND v_required>v_limit THEN
   RETURN jsonb_build_object('ok',false,'reason','PLAN_LIMIT_SEATS');
 END IF;
 RETURN jsonb_build_object('ok',true,'target_email',mail,'target_role',m.role,
   'current_plan',v_plan,'members',v_members,
   'agendas',(SELECT count(*) FROM public.agendas WHERE organization_id=_org),
   'teams',(SELECT count(*) FROM public.teams WHERE organization_id=_org),
   'billing_follows',true,'target_has_business',true);
END $$;

CREATE FUNCTION public.transfer_org_ownership(_org uuid,_member_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_owner uuid; new_owner uuid; preview jsonb;
BEGIN
 -- Serialize against other transfers and invitation additions to this org.
 SELECT owner_id INTO old_owner FROM public.organizations WHERE id=_org FOR UPDATE;
 IF old_owner IS NULL OR old_owner IS DISTINCT FROM auth.uid() THEN
   RETURN jsonb_build_object('ok',false,'reason','NOT_AUTHORIZED');
 END IF;
 SELECT user_id INTO new_owner FROM public.organization_members WHERE id=_member_id AND organization_id=_org FOR UPDATE;
 IF new_owner IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','TARGET_NOT_REGISTERED'); END IF;
 -- Lock both billing accounts in deterministic order, shared with seat enforcement.
 PERFORM pg_advisory_xact_lock(hashtextextended(least(old_owner::text,new_owner::text),73684));
 PERFORM pg_advisory_xact_lock(hashtextextended(greatest(old_owner::text,new_owner::text),73684));
 preview:=public.preview_ownership_transfer(_org,_member_id);
 IF NOT COALESCE((preview->>'ok')::boolean,false) THEN RETURN preview; END IF;
 UPDATE public.organizations SET owner_id=new_owner WHERE id=_org;
 UPDATE public.organization_members SET role='admin' WHERE organization_id=_org AND user_id=old_owner;
 UPDATE public.organization_members SET role='owner' WHERE id=_member_id;
 INSERT INTO public.organization_activity_logs(organization_id,actor_id,action,target_type,target_id,metadata)
 VALUES (_org,old_owner,'ownership_transferred','member',_member_id,jsonb_build_object('previous_owner',old_owner,'new_owner',new_owner));
 RETURN jsonb_build_object('ok',true,'new_owner_email',preview->>'target_email');
END $$;
REVOKE ALL ON FUNCTION public.eligible_ownership_targets(uuid),public.preview_ownership_transfer(uuid,uuid),public.transfer_org_ownership(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.eligible_ownership_targets(uuid),public.preview_ownership_transfer(uuid,uuid),public.transfer_org_ownership(uuid,uuid) TO authenticated;

-- Foreign keys alone do not prove that related rows belong to the same tenant.
CREATE FUNCTION public.guard_org_related_rows() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_TABLE_NAME='agenda_permissions' THEN
   IF NOT EXISTS (SELECT 1 FROM public.agendas WHERE id=NEW.agenda_id AND organization_id=NEW.organization_id) THEN
     RAISE EXCEPTION 'AGENDA_GRANT_TENANT_MISMATCH';
   END IF;
 ELSIF NEW.member_id IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM public.organization_members m WHERE m.id=NEW.member_id AND m.organization_id=NEW.organization_id
   AND (NEW.user_id IS NULL OR m.user_id=NEW.user_id)
 ) THEN RAISE EXCEPTION 'TEAM_MEMBER_TENANT_MISMATCH'; END IF;
 IF NEW.team_id IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM public.teams WHERE id=NEW.team_id AND organization_id=NEW.organization_id
 ) THEN RAISE EXCEPTION 'TEAM_TENANT_MISMATCH'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_org_related_rows() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER agenda_permissions_guard_tenant BEFORE INSERT OR UPDATE ON public.agenda_permissions
FOR EACH ROW EXECUTE FUNCTION public.guard_org_related_rows();
CREATE TRIGGER team_members_guard_tenant BEFORE INSERT OR UPDATE ON public.team_members
FOR EACH ROW EXECUTE FUNCTION public.guard_org_related_rows();
DROP POLICY IF EXISTS "members read own agenda permissions" ON public.agenda_permissions;
CREATE POLICY "active members read agenda permissions" ON public.agenda_permissions FOR SELECT TO authenticated
USING (public.is_org_member(organization_id,auth.uid()) AND (user_id=auth.uid() OR public.has_org_min_role(organization_id,auth.uid(),'admin')));
DROP POLICY IF EXISTS "org members read team members" ON public.team_members;
CREATE POLICY "active org members read team members" ON public.team_members FOR SELECT TO authenticated
USING (public.is_org_member(organization_id,auth.uid()));
NOTIFY pgrst, 'reload schema';
