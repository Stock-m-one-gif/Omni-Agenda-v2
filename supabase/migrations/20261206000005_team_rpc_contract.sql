-- Restore the SQL entry points used by the Business UI on a fresh database.
-- Every definer derives the caller from auth.uid(), checks organization scope,
-- and uses explicit privileges. These are not production data operations.

CREATE FUNCTION public.share_existing_agendas(_org uuid,_agenda_ids uuid[])
RETURNS TABLE(agenda_id uuid,shared boolean,reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.agendas; v_id uuid;
BEGIN
 IF NOT public.has_org_min_role(_org,auth.uid(),'manager') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 IF coalesce(cardinality(_agenda_ids),0)>100 THEN RAISE EXCEPTION 'TOO_MANY_AGENDAS'; END IF;
 FOR v_id IN SELECT DISTINCT x FROM unnest(_agenda_ids) x ORDER BY x LOOP
   agenda_id:=v_id; shared:=false;
   SELECT * INTO a FROM public.agendas WHERE id=v_id AND user_id=auth.uid() FOR UPDATE;
   IF NOT FOUND THEN reason:='NOT_FOUND';
   ELSIF a.organization_id=_org THEN reason:='ALREADY_SHARED';
   ELSIF a.organization_id IS NOT NULL THEN reason:='SHARED_ELSEWHERE';
   ELSE
     PERFORM public.share_existing_agenda(v_id,_org);
     shared:=true; reason:=NULL;
   END IF;
   RETURN NEXT;
 END LOOP;
END $$;

-- A personal agenda was previously returned to any signed-in caller who
-- guessed its UUID. Require ownership even on the already-personal path.
CREATE OR REPLACE FUNCTION public.unshare_agenda(_agenda uuid)
RETURNS public.agendas LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.agendas;
BEGIN
 SELECT * INTO a FROM public.agendas WHERE id=_agenda AND user_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 IF a.organization_id IS NULL THEN RETURN a; END IF;
 IF NOT public.has_org_min_role(a.organization_id,auth.uid(),'admin') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 DELETE FROM public.agenda_permissions WHERE agenda_id=_agenda;
 UPDATE public.agendas SET organization_id=NULL,is_shared=false WHERE id=_agenda RETURNING * INTO a;
 UPDATE public.events SET organization_id=NULL,user_id=a.user_id,assigned_to=NULL,assigned_by=NULL,assigned_at=NULL WHERE agenda_id=_agenda;
 RETURN a;
END $$;

CREATE FUNCTION public.preview_unshare_agenda(_org uuid,_agenda uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.agendas;
BEGIN
 IF NOT public.has_org_min_role(_org,auth.uid(),'admin') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 SELECT * INTO a FROM public.agendas WHERE id=_agenda AND organization_id=_org AND user_id=auth.uid();
 IF NOT FOUND THEN RETURN jsonb_build_object('found',false); END IF;
 RETURN jsonb_build_object('found',true,'name',a.name,
   'events',(SELECT count(*) FROM public.events WHERE agenda_id=_agenda),
   'assigned',(SELECT count(*) FROM public.events WHERE agenda_id=_agenda AND assigned_to IS NOT NULL),
   'grants',(SELECT count(*) FROM public.agenda_permissions WHERE agenda_id=_agenda),
   'owner_email',(SELECT email FROM auth.users WHERE id=a.user_id));
END $$;

CREATE FUNCTION public.auto_share_agendas_for_member(_org uuid,_user uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n int;
BEGIN
 IF NOT public.has_org_min_role(_org,auth.uid(),'admin') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 IF NOT public.is_org_member(_org,_user) THEN RAISE EXCEPTION 'NOT_ACTIVE_MEMBER'; END IF;
 IF public.has_org_min_role(_org,_user,'manager') THEN RETURN 0; END IF;
 -- Explicit admin action, minimal agenda visibility, not all financial rows.
 INSERT INTO public.agenda_permissions(organization_id,agenda_id,user_id,permissions,granted_by)
 SELECT _org,a.id,_user,ARRAY['agenda.view','shared.view'],auth.uid()
 FROM public.agendas a WHERE a.organization_id=_org AND NOT public.has_agenda_perm(a.id,_user,'agenda.view')
 ON CONFLICT (agenda_id,user_id) WHERE user_id IS NOT NULL DO UPDATE
 SET permissions=ARRAY(SELECT DISTINCT p FROM unnest(agenda_permissions.permissions||EXCLUDED.permissions) p);
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;

-- Reject foreign/nonmember assignees, including direct API writes.
CREATE FUNCTION public.guard_task_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to THEN RETURN NEW; END IF;
 IF NEW.assigned_to IS NOT NULL THEN
   IF NEW.organization_id IS NULL OR NOT public.is_org_member(NEW.organization_id,NEW.assigned_to) THEN
     RAISE EXCEPTION 'ASSIGNEE_NOT_ACTIVE_MEMBER';
   END IF;
 END IF;
 -- The invoker may be a privileged maintenance/offboarding function; for
 -- client writes, RLS applies and the caller must have assignment permission.
 IF NEW.organization_id IS NOT NULL AND auth.uid() IS NOT NULL AND
    NOT public.has_org_min_role(NEW.organization_id,auth.uid(),'manager') AND
    NOT public.has_agenda_perm(NEW.agenda_id,auth.uid(),'tasks.assign') THEN
   RAISE EXCEPTION 'NOT_AUTHORIZED_ASSIGNMENT';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_task_assignment() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER events_guard_assignment BEFORE INSERT OR UPDATE OF assigned_to ON public.events
FOR EACH ROW WHEN (NEW.assigned_to IS NOT NULL) EXECUTE FUNCTION public.guard_task_assignment();
-- Unassignments are guarded separately at invoker level; trusted cleanup RPCs
-- legitimately clear assignments on behalf of offboarding.
CREATE FUNCTION public.guard_direct_unassignment() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF current_user IN ('authenticated','anon') AND OLD.assigned_to IS NOT NULL AND NEW.assigned_to IS NULL AND
    NOT public.has_org_min_role(OLD.organization_id,auth.uid(),'manager') AND
    NOT public.has_agenda_perm(OLD.agenda_id,auth.uid(),'tasks.assign') THEN
   RAISE EXCEPTION 'NOT_AUTHORIZED_ASSIGNMENT';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER events_guard_unassignment BEFORE UPDATE OF assigned_to ON public.events FOR EACH ROW EXECUTE FUNCTION public.guard_direct_unassignment();

CREATE FUNCTION public.assign_task(_task uuid,_assignee uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e public.events;
BEGIN
 SELECT * INTO e FROM public.events WHERE id=_task FOR UPDATE;
 IF NOT FOUND OR e.organization_id IS NULL OR e.type<>'task' OR
   NOT public.is_org_member(e.organization_id,auth.uid()) OR
   NOT (public.has_org_min_role(e.organization_id,auth.uid(),'manager') OR public.has_agenda_perm(e.agenda_id,auth.uid(),'tasks.assign')) THEN
   RETURN jsonb_build_object('ok',false,'reason','NOT_AUTHORIZED');
 END IF;
 IF _assignee IS NOT NULL AND NOT public.is_org_member(e.organization_id,_assignee) THEN
   RETURN jsonb_build_object('ok',false,'reason','ASSIGNEE_NOT_ACTIVE_MEMBER');
 END IF;
 UPDATE public.events SET assigned_to=_assignee,assigned_by=CASE WHEN _assignee IS NOT NULL THEN auth.uid() END,
 assigned_at=CASE WHEN _assignee IS NOT NULL THEN now() END WHERE id=_task;
 INSERT INTO public.organization_activity_logs(organization_id,actor_id,action,target_type,target_id,metadata)
 VALUES(e.organization_id,auth.uid(),'task_assigned','task',_task,jsonb_build_object('assigned_to',_assignee));
 RETURN jsonb_build_object('ok',true);
END $$;

CREATE FUNCTION public.my_assigned_tasks(_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NOT public.is_org_member(_org,auth.uid()) THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 SELECT jsonb_build_object('open',count(*) FILTER(WHERE status<>'completed'),
 'overdue',count(*) FILTER(WHERE status<>'completed' AND date<current_date),
 'today',count(*) FILTER(WHERE status<>'completed' AND date=current_date),
 'completed',count(*) FILTER(WHERE status='completed')) INTO result
 FROM public.events WHERE organization_id=_org AND assigned_to=auth.uid() AND type='task';
 RETURN result;
END $$;

-- Direct deletes must also revoke team-attributed grants; otherwise the
-- existing foreign key ON DELETE SET NULL preserves unwanted access.
CREATE FUNCTION public.revoke_team_grants() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_TABLE_NAME='teams' THEN
   DELETE FROM public.agenda_permissions WHERE organization_id=OLD.organization_id AND team_id=OLD.id;
 ELSE
   DELETE FROM public.agenda_permissions WHERE organization_id=OLD.organization_id AND team_id=OLD.team_id
     AND ((OLD.user_id IS NOT NULL AND user_id=OLD.user_id) OR
          (OLD.email IS NOT NULL AND lower(email)=lower(OLD.email)));
 END IF;
 RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.revoke_team_grants() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER teams_revoke_grants BEFORE DELETE ON public.teams FOR EACH ROW EXECUTE FUNCTION public.revoke_team_grants();
CREATE TRIGGER team_members_revoke_grants BEFORE DELETE ON public.team_members FOR EACH ROW EXECUTE FUNCTION public.revoke_team_grants();

CREATE FUNCTION public.preview_team_deletion(_org uuid,_team uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE t public.teams;
BEGIN
 IF NOT public.has_org_min_role(_org,auth.uid(),'admin') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 SELECT * INTO t FROM public.teams WHERE id=_team AND organization_id=_org;
 IF NOT FOUND THEN RETURN jsonb_build_object('found',false); END IF;
 RETURN jsonb_build_object('found',true,'name',t.name,
 'members',(SELECT count(*) FROM public.team_members WHERE team_id=_team AND organization_id=_org),
 'grants',(SELECT count(*) FROM public.agenda_permissions WHERE team_id=_team AND organization_id=_org),
 'agendas',(SELECT count(DISTINCT agenda_id) FROM public.agenda_permissions WHERE team_id=_team AND organization_id=_org));
END $$;

CREATE FUNCTION public.delete_team(_org uuid,_team uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p jsonb;
BEGIN
 IF NOT public.has_org_min_role(_org,auth.uid(),'admin') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 PERFORM 1 FROM public.teams WHERE id=_team AND organization_id=_org FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','NOT_FOUND'); END IF;
 p:=public.preview_team_deletion(_org,_team);
 DELETE FROM public.teams WHERE id=_team AND organization_id=_org;
 INSERT INTO public.organization_activity_logs(organization_id,actor_id,action,target_type,target_id,metadata)
 VALUES(_org,auth.uid(),'team_deleted','team',_team,p);
 RETURN jsonb_build_object('ok',true,'grants_revoked',p->'grants','members_removed',p->'members');
END $$;

CREATE FUNCTION public.preview_team_member_removal(_org uuid,_member uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE m public.team_members;
BEGIN
 IF NOT public.has_org_min_role(_org,auth.uid(),'admin') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 SELECT * INTO m FROM public.team_members WHERE id=_member AND organization_id=_org;
 IF NOT FOUND THEN RETURN jsonb_build_object('found',false); END IF;
 RETURN jsonb_build_object('found',true,'email',m.email,'role',m.role,'team_name',(SELECT name FROM public.teams WHERE id=m.team_id),
 'is_pending',m.user_id IS NULL,'grants',(SELECT count(*) FROM public.agenda_permissions WHERE organization_id=_org AND team_id=m.team_id
 AND ((m.user_id IS NOT NULL AND user_id=m.user_id) OR (m.email IS NOT NULL AND lower(email)=lower(m.email)))));
END $$;

REVOKE ALL ON FUNCTION public.share_existing_agendas(uuid,uuid[]),public.preview_unshare_agenda(uuid,uuid),
 public.auto_share_agendas_for_member(uuid,uuid),public.assign_task(uuid,uuid),public.my_assigned_tasks(uuid),
 public.preview_team_deletion(uuid,uuid),public.delete_team(uuid,uuid),public.preview_team_member_removal(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.share_existing_agendas(uuid,uuid[]),public.preview_unshare_agenda(uuid,uuid),
 public.auto_share_agendas_for_member(uuid,uuid),public.assign_task(uuid,uuid),public.my_assigned_tasks(uuid),
 public.preview_team_deletion(uuid,uuid),public.delete_team(uuid,uuid),public.preview_team_member_removal(uuid,uuid) TO authenticated;
-- Reports and activity are scoped independently of a browser's UI checks.
CREATE FUNCTION public.org_has_report_permission(_org uuid,_perm text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT public.is_org_member(_org,auth.uid()) AND (
   public.has_org_min_role(_org,auth.uid(),'manager') OR EXISTS (
     SELECT 1 FROM public.agenda_permissions p JOIN public.agendas a ON a.id=p.agenda_id
     WHERE p.organization_id=_org AND a.organization_id=_org AND p.user_id=auth.uid()
     AND public.perm_satisfied(p.permissions,_perm)))
$$;
REVOKE ALL ON FUNCTION public.org_has_report_permission(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.org_has_report_permission(uuid,text) TO authenticated;

CREATE FUNCTION public.org_team_analytics_range(_org uuid,_from date,_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NOT public.org_has_report_permission(_org,'analytics.view') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 IF _from IS NULL OR _to IS NULL OR _to<_from OR _to-_from>366 THEN RAISE EXCEPTION 'INVALID_DATE_RANGE'; END IF;
 WITH scoped AS MATERIALIZED (
   SELECT e.* FROM public.events e WHERE e.organization_id=_org
   AND public.has_agenda_perm(e.agenda_id,auth.uid(),'analytics.view')
 ), filtered AS (SELECT * FROM scoped WHERE date BETWEEN _from AND _to),
 per_member AS (
   SELECT m.user_id,p.display_name,m.role,count(e.id) assigned,
     count(e.id) FILTER(WHERE e.status='completed') completed,
     count(e.id) FILTER(WHERE e.status<>'completed' AND e.date<current_date) overdue,
     coalesce(round(100.0*count(e.id) FILTER(WHERE e.status='completed')/nullif(count(e.id),0)),0) completion_rate
   FROM public.organization_members m LEFT JOIN public.profiles p ON p.id=m.user_id
   LEFT JOIN filtered e ON e.assigned_to=m.user_id
   WHERE m.organization_id=_org AND m.status='active'
   GROUP BY m.user_id,p.display_name,m.role
 ), series AS (
   SELECT d::date AS "day",(SELECT count(*) FROM scoped e WHERE e.created_at::date=d::date) created,
    (SELECT count(*) FROM scoped e WHERE e.completed_at::date=d::date) completed
   FROM generate_series(_from::timestamp,_to::timestamp,interval '1 day') d
 )
 SELECT jsonb_build_object('from',_from,'to',_to,'members',(SELECT count(*) FROM per_member),
  'tasks_total',count(*),'tasks_completed',count(*) FILTER(WHERE status='completed'),
  'tasks_pending',count(*) FILTER(WHERE status<>'completed'),
  'tasks_overdue',count(*) FILTER(WHERE status<>'completed' AND date<current_date),
  'tasks_unassigned',count(*) FILTER(WHERE assigned_to IS NULL),
  'per_member',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.user_id) FROM per_member p),'[]'::jsonb),
  'activity_series',coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.day) FROM series s),'[]'::jsonb))
 INTO result FROM filtered;
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.org_team_analytics(_org uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT public.org_team_analytics_range(_org,current_date-29,current_date)
$$;

-- An agenda grant cannot expose organization-wide audit metadata. Allow the
-- organization management roles only; this also applies to direct REST reads.
DROP POLICY IF EXISTS "org members read activity" ON public.organization_activity_logs;
CREATE POLICY "org managers read activity" ON public.organization_activity_logs
FOR SELECT TO authenticated USING(public.has_org_min_role(organization_id,auth.uid(),'manager'));

CREATE FUNCTION public.org_activity_feed(_org uuid,_actor uuid,_action text,_from timestamptz,_before text,_limit int)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE n int:=least(greatest(coalesce(_limit,50),1),200); at_cursor timestamptz; id_cursor uuid; result jsonb;
BEGIN
 IF NOT public.has_org_min_role(_org,auth.uid(),'manager') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 IF _before IS NOT NULL THEN
   at_cursor:=split_part(_before,'|',1)::timestamptz;
   id_cursor:=nullif(split_part(_before,'|',2),'')::uuid;
 END IF;
 WITH filtered AS (
   SELECT l.*,coalesce(p.display_name,u.email,'Unknown') actor_name,u.email actor_email
   FROM public.organization_activity_logs l LEFT JOIN auth.users u ON u.id=l.actor_id
   LEFT JOIN public.profiles p ON p.id=l.actor_id
   WHERE l.organization_id=_org AND (_actor IS NULL OR l.actor_id=_actor) AND (_action IS NULL OR l.action=_action)
    AND (_from IS NULL OR l.created_at>=_from)
    AND (at_cursor IS NULL OR l.created_at<at_cursor OR (l.created_at=at_cursor AND l.id<id_cursor))
   ORDER BY l.created_at DESC,l.id DESC LIMIT n+1
 ), page AS (SELECT * FROM filtered ORDER BY created_at DESC,id DESC LIMIT n)
 SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY created_at DESC,id DESC) FROM page),'[]'::jsonb),
 'count',(SELECT count(*) FROM page),
 'next_before',CASE WHEN (SELECT count(*) FROM filtered)>n THEN
   (SELECT created_at::text||'|'||id::text FROM page ORDER BY created_at ASC,id ASC LIMIT 1) END)
 INTO result;
 RETURN result;
END $$;
CREATE FUNCTION public.org_activity_filters(_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.has_org_min_role(_org,auth.uid(),'manager') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 RETURN jsonb_build_object('actions',coalesce((SELECT jsonb_agg(DISTINCT action ORDER BY action) FROM public.organization_activity_logs WHERE organization_id=_org),'[]'::jsonb),
 'actors',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.name) FROM (
 SELECT DISTINCT l.actor_id id,coalesce(p.display_name,u.email,'Unknown') name
 FROM public.organization_activity_logs l LEFT JOIN public.profiles p ON p.id=l.actor_id LEFT JOIN auth.users u ON u.id=l.actor_id
 WHERE l.organization_id=_org AND l.actor_id IS NOT NULL) a),'[]'::jsonb));
END $$;

-- Effective permission explanation mirrors the database permission check
-- rather than the UI's raw list of explicit grants.
CREATE FUNCTION public.explain_member_access(_org uuid,_user uuid,_agenda uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.org_role; grants text[]; platform boolean; team text; permissions jsonb; catalog text[]:=ARRAY['agenda.view','agenda.edit','agenda.delete','agenda.share','agenda.manage_members','agenda.*','shared.view','shared.create','shared.manage_access','shared.*','events.view','events.view_all','events.create','events.edit','events.delete','events.edit_all','events.delete_all','events.*','tasks.view','tasks.view_all','tasks.create','tasks.edit','tasks.delete','tasks.edit_all','tasks.delete_all','tasks.assign','tasks.complete','tasks.complete_all','tasks.*','reminders.view','reminders.view_all','reminders.create','reminders.edit','reminders.delete','reminders.edit_all','reminders.delete_all','reminders.*','revenue.view','revenue.view_all','revenue.create','revenue.edit','revenue.delete','revenue.edit_all','revenue.delete_all','revenue.export','revenue.*','expenses.view','expenses.view_all','expenses.create','expenses.edit','expenses.delete','expenses.edit_all','expenses.delete_all','expenses.export','expenses.*','purchases.view','purchases.view_all','purchases.create','purchases.edit','purchases.delete','purchases.edit_all','purchases.delete_all','purchases.export','purchases.*','transfers.view','transfers.view_all','transfers.create','transfers.edit','transfers.delete','transfers.edit_all','transfers.delete_all','transfers.export','transfers.*','analytics.view','analytics.export','analytics.*','reports.view','reports.export','reports.*','ai.use','ai.*','team.view','team.add_members','team.remove_members','team.manage_permissions','team.settings','team.*','activity.view','activity.export','activity.*'];
BEGIN
 IF NOT public.has_org_min_role(_org,auth.uid(),'admin') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.agendas WHERE id=_agenda AND organization_id=_org) THEN RETURN jsonb_build_object('ok',false,'reason','AGENDA_NOT_FOUND'); END IF;
 r:=public.org_role_of(_org,_user);
 IF r IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','NOT_A_MEMBER'); END IF;
 platform:=public.is_platform_owner(_user);
 SELECT p.permissions INTO grants FROM public.agenda_permissions p WHERE p.organization_id=_org AND p.agenda_id=_agenda AND p.user_id=_user;
 SELECT t.name INTO team FROM public.team_members m JOIN public.teams t ON t.id=m.team_id AND t.organization_id=_org WHERE m.organization_id=_org AND m.user_id=_user ORDER BY t.name LIMIT 1;
 SELECT jsonb_agg(jsonb_build_object('module',split_part(k,'.',1),'perm',k,'granted',src IS NOT NULL,'source',src)) INTO permissions
 FROM (SELECT k,CASE WHEN platform THEN 'platform_owner'
   WHEN r IN ('owner','admin') THEN 'org_role:'||r
   WHEN r='manager' AND (split_part(k,'.',1) IN ('agenda','shared','events','tasks','reminders','revenue','expenses','transfers','purchases')
    OR k IN ('analytics.view','reports.view','team.view','activity.view')) THEN 'org_role:manager'
   WHEN k=ANY(grants) THEN 'grant'
   WHEN '*'=ANY(grants) OR (split_part(k,'.',1)||'.*')=ANY(grants) THEN 'wildcard'
   WHEN (k||'_all')=ANY(grants) THEN 'scope' END src FROM unnest(catalog) k) x;
 RETURN jsonb_build_object('ok',true,'org_role',r,'team_name',team,'is_platform_owner',platform,
  'grant',coalesce(grants,ARRAY[]::text[]),'permissions',permissions);
END $$;
CREATE FUNCTION public.agenda_access_overview(_org uuid,_agenda uuid)
RETURNS TABLE(user_id uuid,email text,display_name text,org_role text,can_view boolean,can_edit boolean,explicit_grants integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.has_org_min_role(_org,auth.uid(),'admin') THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.agendas WHERE id=_agenda AND organization_id=_org) THEN RETURN; END IF;
 RETURN QUERY SELECT m.user_id,u.email,p.display_name,m.role::text,
  public.has_agenda_perm(_agenda,m.user_id,'agenda.view'),public.has_agenda_perm(_agenda,m.user_id,'agenda.edit'),
  coalesce(cardinality(g.permissions),0)
 FROM public.organization_members m JOIN auth.users u ON u.id=m.user_id LEFT JOIN public.profiles p ON p.id=m.user_id
 LEFT JOIN public.agenda_permissions g ON g.organization_id=_org AND g.agenda_id=_agenda AND g.user_id=m.user_id
 WHERE m.organization_id=_org AND m.status='active' ORDER BY m.role,u.email;
END $$;
REVOKE ALL ON FUNCTION public.org_team_analytics_range(uuid,date,date),public.org_activity_feed(uuid,uuid,text,timestamptz,text,int),
 public.org_activity_filters(uuid),public.explain_member_access(uuid,uuid,uuid),public.agenda_access_overview(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.org_team_analytics_range(uuid,date,date),public.org_activity_feed(uuid,uuid,text,timestamptz,text,int),
 public.org_activity_filters(uuid),public.explain_member_access(uuid,uuid,uuid),public.agenda_access_overview(uuid,uuid) TO authenticated;

NOTIFY pgrst,'reload schema';
