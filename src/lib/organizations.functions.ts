/**
 * Business organizations: creation, members, roles, shared agendas,
 * task assignment, team analytics and organization activity history.
 *
 * Every call runs as the signed-in user (RLS applies) and the plan/role rules
 * are additionally enforced by database policies and functions.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasOrgPermission } from "./teams.server";
import { z } from "zod";
import { getPlan, isPlatformOwner } from "./entitlements.server";

type AnyClient = any;

const uuid = z.string().uuid();
const roleSchema = z.enum(["owner", "admin", "manager", "member"]);
const RANK = { member: 1, manager: 2, admin: 3, owner: 4 } as const;

const requireBusiness = async (supabase: AnyClient, userId: string) => {
  if (await isPlatformOwner(supabase, userId)) return;
  const plan = await getPlan(supabase, userId);
  if (plan !== "business") throw new Error("PLAN_REQUIRED_BUSINESS");
};

const roleIn = async (supabase: AnyClient, org: string, userId: string) => {
  const { data } = await supabase
    .from("organization_members")
    .select("role")
    .eq("organization_id", org)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  return (data?.role ?? null) as keyof typeof RANK | null;
};

const requireRole = async (
  supabase: AnyClient,
  org: string,
  userId: string,
  min: keyof typeof RANK,
) => {
  const role = await roleIn(supabase, org, userId);
  if (!role || RANK[role] < RANK[min]) throw new Error("NOT_AUTHORIZED");
  return role;
};

const logOrg = async (
  supabase: AnyClient,
  org: string,
  actor: string,
  action: string,
  target_type?: string,
  target_id?: string | null,
  metadata?: Record<string, unknown>,
) => {
  await supabase.from("organization_activity_logs").insert({
    organization_id: org,
    actor_id: actor,
    action,
    target_type: target_type ?? null,
    target_id: target_id ?? null,
    metadata: metadata ?? null,
  });
};

/* ------------------------------ organizations ------------------------------ */

export const myOrganizations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: memberships } = await supabase
      .from("organization_members")
      .select("organization_id, role, status")
      .eq("user_id", context.userId)
      .eq("status", "active");
    const ids = (memberships ?? []).map((m: any) => m.organization_id);
    if (!ids.length) return { organizations: [] as any[] };
    const { data: orgs } = await supabase.from("organizations").select("*").in("id", ids);
    return {
      organizations: (orgs ?? []).map((o: any) => ({
        ...o,
        role: memberships?.find((m: any) => m.organization_id === o.id)?.role ?? "member",
      })),
    };
  });

export const createOrganization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        name: z.string().trim().min(2).max(80),
        description: z.string().max(300).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    try {
      await requireBusiness(supabase, context.userId);
    } catch {
      return { ok: false as const, error: "PLAN_REQUIRED_BUSINESS" };
    }
    const { data: org, error } = await supabase
      .from("organizations")
      .insert({ name: data.name, description: data.description ?? null, owner_id: context.userId })
      .select()
      .single();
    if (error) return { ok: false as const, error: error.message };
    await supabase.from("organization_members").insert({
      organization_id: org.id,
      user_id: context.userId,
      role: "owner",
      status: "active",
      joined_at: new Date().toISOString(),
    });
    await logOrg(supabase, org.id, context.userId, "organization_created", "organization", org.id, {
      name: org.name,
    });
    return { ok: true as const, organization: org };
  });

export const updateOrganization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: uuid,
        name: z.string().trim().min(2).max(80).optional(),
        description: z.string().max(300).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    try {
      await requireRole(supabase, data.id, context.userId, "admin");
    } catch {
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    }
    const patch: Record<string, unknown> = {};
    if (data.name) patch["name"] = data.name;
    if (data.description !== undefined) patch["description"] = data.description;
    const { error } = await supabase.from("organizations").update(patch).eq("id", data.id);
    if (error) return { ok: false as const, error: error.message };
    await logOrg(
      supabase,
      data.id,
      context.userId,
      "organization_settings_changed",
      "organization",
      data.id,
      patch,
    );
    return { ok: true as const };
  });

/* --------------------------------- members --------------------------------- */

export const listMembers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    if (!(await roleIn(supabase, data.organizationId, context.userId)))
      return { ok: false as const, members: [] };
    // `removed` est un état de sortie, pas un membre. Le laisser dans la liste
    // affichait une ligne fantôme avec un sélecteur de rôle actif — on pouvait
    // promouvoir administrateur quelqu'un qui était déjà parti.
    const { data: members } = await supabase
      .from("organization_members")
      .select("*")
      .eq("organization_id", data.organizationId)
      .neq("status", "removed")
      .order("created_at", { ascending: true });
    const ids = (members ?? []).map((m: any) => m.user_id).filter(Boolean);
    const { data: profiles } = ids.length
      ? await supabase.from("profiles").select("id, display_name").in("id", ids)
      : { data: [] as any[] };
    return {
      ok: true as const,
      members: (members ?? []).map((m: any) => ({
        ...m,
        display_name: profiles?.find((p: any) => p.id === m.user_id)?.display_name ?? null,
      })),
    };
  });

export const inviteMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        organizationId: uuid,
        email: z.string().email().max(180),
        role: roleSchema.default("member"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    try {
      await requireRole(supabase, data.organizationId, context.userId, "admin");
    } catch {
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    }
    if (data.role === "owner") return { ok: false as const, error: "INVALID_ROLE" };
    const { error } = await supabase.from("organization_members").insert({
      organization_id: data.organizationId,
      email: data.email.toLowerCase(),
      role: data.role,
      status: "invited",
      invited_by: context.userId,
      invited_at: new Date().toISOString(),
    });
    if (error) return { ok: false as const, error: error.message };
    // The membership row is the source of truth: a mail failure must not fail
    // the invite, the email can always be re-queued later.
    let emailQueued = false;
    try {
      const { data: queued } = await supabase.rpc("queue_org_invite_email", {
        _organization_id: data.organizationId,
        _email: data.email.toLowerCase(),
        _role: data.role,
      });
      emailQueued = queued === true;
    } catch {
      emailQueued = false;
    }
    await logOrg(supabase, data.organizationId, context.userId, "member_invited", "member", null, {
      email: data.email,
      role: data.role,
      email_queued: emailQueued,
    });
    return { ok: true as const, emailQueued };
  });

export const changeMemberRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ organizationId: uuid, memberId: uuid, role: roleSchema }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    try {
      await requireRole(supabase, data.organizationId, context.userId, "admin");
    } catch {
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    }
    if (data.role === "owner") return { ok: false as const, error: "INVALID_ROLE" };
    const { error } = await supabase
      .from("organization_members")
      .update({ role: data.role })
      .eq("id", data.memberId)
      .eq("organization_id", data.organizationId);
    if (error) return { ok: false as const, error: error.message };
    await logOrg(
      supabase,
      data.organizationId,
      context.userId,
      "role_changed",
      "member",
      data.memberId,
      { role: data.role },
    );
    return { ok: true as const };
  });

export const removeMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid, memberId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    try {
      await requireRole(supabase, data.organizationId, context.userId, "admin");
    } catch {
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    }
    // Passe par remove_org_member() (migration 20260826000001) : un simple
    // DELETE laissait la personne lire et modifier ses tâches assignées, et
    // conservait ses droits par agenda. La RPC désassigne, révoque, sort des
    // équipes et journalise — le tout dans une seule transaction.
    const { data: res, error } = await supabase.rpc("remove_org_member", {
      _org: data.organizationId,
      _member_id: data.memberId,
    });
    if (error) return { ok: false as const, error: error.message };
    const out = res as {
      ok: boolean;
      reason?: string;
      events_unassigned?: number;
      grants_revoked?: number;
    };
    if (!out?.ok) return { ok: false as const, error: out?.reason ?? "UNKNOWN" };
    return {
      ok: true as const,
      eventsUnassigned: out.events_unassigned ?? 0,
      grantsRevoked: out.grants_revoked ?? 0,
    };
  });

/** Ce que le retrait va toucher — alimente la boîte de confirmation. */
export const previewRemoval = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid, memberId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: res, error } = await supabase.rpc("preview_member_removal", {
      _org: data.organizationId,
      _member_id: data.memberId,
    });
    if (error) return null;
    return res as {
      found: boolean;
      email: string | null;
      role: string;
      status: string;
      is_owner: boolean;
      is_self: boolean;
      is_pending: boolean;
      assigned_events: number;
      agenda_grants: number;
      teams: number;
    };
  });

/* ---------------------------- shared agendas ------------------------------- */

export const createSharedAgenda = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        organizationId: uuid,
        name: z.string().trim().min(1).max(60),
        description: z.string().max(200).optional(),
        color: z.string().max(20).optional(),
        icon: z.string().max(40).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    try {
      await requireRole(supabase, data.organizationId, context.userId, "manager");
    } catch {
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    }
    const { data: agenda, error } = await supabase
      .from("agendas")
      .insert({
        user_id: context.userId,
        organization_id: data.organizationId,
        is_shared: true,
        name: data.name,
        description: data.description ?? null,
        color: data.color ?? "#3b82f6",
        icon: data.icon ?? "Users",
      })
      .select()
      .single();
    if (error) return { ok: false as const, error: error.message };
    await logOrg(
      supabase,
      data.organizationId,
      context.userId,
      "agenda_shared",
      "agenda",
      agenda.id,
      { name: agenda.name },
    );
    return { ok: true as const, agenda };
  });

/** Personal agendas the caller can share with the organization. */
export const listShareableAgendas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    try {
      await requireRole(supabase, data.organizationId, context.userId, "manager");
    } catch {
      if (!(await isPlatformOwner(supabase, context.userId)))
        return { ok: false as const, agendas: [] as any[] };
    }
    const { data: agendas } = await supabase
      .from("agendas")
      .select("id, name, color, icon")
      .eq("user_id", context.userId)
      .is("organization_id", null)
      .order("name", { ascending: true });
    return { ok: true as const, agendas: agendas ?? [] };
  });

/** Shares EXISTING agendas with the organization (no new agenda is created). */
export const shareExistingAgendas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ organizationId: uuid, agendaIds: z.array(uuid).min(1) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: rows, error } = await supabase.rpc("share_existing_agendas", {
      _org: data.organizationId,
      _agenda_ids: data.agendaIds,
    });
    if (error) return { ok: false as const, error: error.message, results: [] as any[] };
    const results = (rows ?? []) as { agenda_id: string; shared: boolean; reason: string }[];
    for (const r of results) {
      if (r.shared)
        await logOrg(
          supabase,
          data.organizationId,
          context.userId,
          "agenda_shared",
          "agenda",
          r.agenda_id,
        );
    }
    return { ok: true as const, results };
  });

/** Moves a shared agenda back to the owner's personal scope. */
export const unshareAgenda = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid, agendaId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: ok, error } = await supabase.rpc("unshare_agenda", { _agenda_id: data.agendaId });
    if (error || !ok) return { ok: false as const, error: error?.message ?? "Could not unshare" };
    await logOrg(
      supabase,
      data.organizationId,
      context.userId,
      "agenda_unshared",
      "agenda",
      data.agendaId,
    );
    return { ok: true as const };
  });

/** Ce que le retrait d'un agenda va coûter — alimente la confirmation. */
export const previewUnshare = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid, agendaId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: res, error } = await supabase.rpc("preview_unshare_agenda", {
      _org: data.organizationId,
      _agenda: data.agendaId,
    });
    if (error) return null;
    return res as {
      found: boolean;
      name: string;
      events: number;
      assigned: number;
      grants: number;
      owner_email: string | null;
    };
  });

/**
 * Donne au nouvel arrivant un accès en lecture aux agendas partagés.
 *
 * Sans cela, quelqu'un qui accepte une invitation entre dans une organisation
 * qui a déjà des agendas partagés et n'en voit AUCUN — il faut qu'un admin le
 * rattache un par un depuis l'onglet Permissions. Sur vingt personnes, c'est la
 * tâche qu'on oublie.
 */
export const autoShareForMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid, userId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: n, error } = await supabase.rpc("auto_share_agendas_for_member", {
      _org: data.organizationId,
      _user: data.userId,
    });
    if (error) return { ok: false as const, error: error.message, shared: 0 };
    return { ok: true as const, shared: (n as number) ?? 0 };
  });

export const listSharedAgendas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    if (!(await hasOrgPermission(supabase, data.organizationId, context.userId, "shared.view")))
      return { agendas: [] as any[] };
    const { data: agendas } = await supabase
      .from("agendas")
      .select("*")
      .eq("organization_id", data.organizationId)
      .order("created_at", { ascending: true });
    return { agendas: agendas ?? [] };
  });

/* ------------------------------ task assignment ---------------------------- */

export const listTeamTasks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        organizationId: uuid,
        assignedTo: uuid.optional(),
        status: z.string().max(20).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    if (!(await roleIn(supabase, data.organizationId, context.userId)))
      return { ok: false as const, tasks: [] };
    let q = supabase
      .from("events")
      .select("*")
      .eq("organization_id", data.organizationId)
      .order("date", { ascending: true });
    if (data.assignedTo) q = q.eq("assigned_to", data.assignedTo);
    if (data.status) q = q.eq("status", data.status);
    const { data: tasks } = await q;
    return { ok: true as const, tasks: tasks ?? [] };
  });

/**
 * Les tâches de l'organisation, enrichies du nom de la personne assignée.
 *
 * listTeamTasks() renvoyait `select("*")` sans jointure : l'écran n'aurait
 * affiché qu'un uuid dans la colonne « assigné à ». Elle ne filtrait pas non
 * plus sur `type`, donc elle renvoyait aussi les recettes et les dépenses —
 * qui vivent dans la même table `events` — au milieu des tâches.
 *
 * `mine: true` est le chemin du MEMBRE : il n'a pas besoin d'un rôle manager
 * pour voir ce qu'on lui a confié. C'est la seule vue à laquelle un membre
 * simple a droit, et elle n'existait pas.
 */
export const listAssignableTasks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        organizationId: uuid,
        assignedTo: z.union([uuid, z.literal("unassigned")]).optional(),
        status: z.enum(["pending", "in_progress", "completed"]).optional(),
        mine: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    if (!(await roleIn(supabase, data.organizationId, context.userId)))
      return { ok: false as const, tasks: [] as AnyClient[] };

    let q = supabase
      .from("events")
      .select("*")
      .eq("organization_id", data.organizationId)
      // `events` héberge aussi revenus/dépenses ; ne garder que les tâches.
      .eq("type", "task")
      .order("date", { ascending: true });

    if (data.mine) q = q.eq("assigned_to", context.userId);
    else if (data.assignedTo === "unassigned") q = q.is("assigned_to", null);
    else if (data.assignedTo) q = q.eq("assigned_to", data.assignedTo);

    if (data.status) q = q.eq("status", data.status);

    const { data: tasks, error } = await q;
    if (error) return { ok: false as const, tasks: [] as AnyClient[] };

    // Résoudre les noms en une requête plutôt qu'une par ligne.
    const ids = Array.from(
      new Set((tasks ?? []).map((t: AnyClient) => t.assigned_to).filter(Boolean)),
    );
    const { data: profiles } = ids.length
      ? await supabase.from("profiles").select("id, display_name").in("id", ids)
      : { data: [] as AnyClient[] };

    const today = new Date().toISOString().slice(0, 10);
    return {
      ok: true as const,
      tasks: (tasks ?? []).map((t: AnyClient) => ({
        ...t,
        assignee_name:
          profiles?.find((p: AnyClient) => p.id === t.assigned_to)?.display_name ?? null,
        // Calculé côté serveur : le client et le serveur ne sont pas forcément
        // dans le même fuseau, et « en retard » ne doit pas dépendre du navigateur.
        is_overdue: t.status !== "completed" && t.date < today,
      })),
    };
  });

export const assignTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ organizationId: uuid, taskId: uuid, assignedTo: uuid.nullable() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    // Passe par assign_task() (migration 20260826000003) : la vérification
    // « la cible est-elle membre ? », l'horodatage et le journal y sont
    // atomiques. L'écran écrivant aussi via supabase-js, dupliquer ces règles
    // ici les rendrait contournables.
    const { data: res, error } = await supabase.rpc("assign_task", {
      _task: data.taskId,
      _assignee: data.assignedTo,
    });
    if (error) return { ok: false as const, error: error.message };
    const out = res as { ok: boolean; reason?: string };
    if (!out?.ok) return { ok: false as const, error: out?.reason ?? "UNKNOWN" };
    return { ok: true as const };
  });

/** Compteurs « mes tâches » — alimente la pastille de navigation. */
export const myTaskCounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: res, error } = await supabase.rpc("my_assigned_tasks", {
      _org: data.organizationId,
    });
    if (error) return null;
    return res as { open: number; overdue: number; today: number; completed: number };
  });

export const createTeamTask = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        organizationId: uuid,
        agendaId: uuid,
        title: z.string().trim().min(1).max(120),
        description: z.string().max(500).optional(),
        date: z.string().min(10).max(10),
        time: z.string().max(8).optional(),
        priority: z.enum(["low", "medium", "high"]).default("medium"),
        assignedTo: uuid.optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    try {
      await requireRole(supabase, data.organizationId, context.userId, "manager");
    } catch {
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    }
    const { data: task, error } = await supabase
      .from("events")
      .insert({
        user_id: context.userId,
        organization_id: data.organizationId,
        agenda_id: data.agendaId,
        title: data.title,
        description: data.description ?? null,
        date: data.date,
        time: data.time ?? null,
        type: "task",
        priority: data.priority,
        status: "pending",
        assigned_to: data.assignedTo ?? null,
        assigned_by: data.assignedTo ? context.userId : null,
        assigned_at: data.assignedTo ? new Date().toISOString() : null,
      })
      .select()
      .single();
    if (error) return { ok: false as const, error: error.message };
    await logOrg(supabase, data.organizationId, context.userId, "task_created", "task", task.id, {
      title: task.title,
    });
    return { ok: true as const, task };
  });

export const setTaskStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        organizationId: uuid,
        taskId: uuid,
        status: z.enum(["pending", "in_progress", "completed"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    if (!(await roleIn(supabase, data.organizationId, context.userId)))
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    const { error } = await supabase
      .from("events")
      .update({
        status: data.status,
        completed_at: data.status === "completed" ? new Date().toISOString() : null,
      })
      .eq("id", data.taskId)
      .eq("organization_id", data.organizationId);
    if (error) return { ok: false as const, error: error.message };
    await logOrg(
      supabase,
      data.organizationId,
      context.userId,
      `task_${data.status}`,
      "task",
      data.taskId,
    );
    return { ok: true as const };
  });

/* ------------------------- analytics + activity ---------------------------- */

export const teamAnalytics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    if (!(await hasOrgPermission(supabase, data.organizationId, context.userId, "analytics.view")))
      return { ok: false as const, data: null };
    const { data: res, error } = await supabase.rpc("org_team_analytics", {
      _org: data.organizationId,
    });
    if (error) return { ok: false as const, data: null };
    return { ok: true as const, data: res };
  });

export const organizationActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ organizationId: uuid, limit: z.number().int().min(1).max(200).optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    if (!(await hasOrgPermission(supabase, data.organizationId, context.userId, "activity.view")))
      return { ok: false as const, rows: [] as any[] };
    const { data: rows } = await supabase
      .from("organization_activity_logs")
      .select("*")
      .eq("organization_id", data.organizationId)
      .order("created_at", { ascending: false })
      .limit(data.limit ?? 50);
    return { rows: rows ?? [] };
  });

/** Organization-level billing snapshot for the owner/admin. */
export const organizationBilling = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    try {
      await requireRole(supabase, data.organizationId, context.userId, "admin");
    } catch {
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    }
    const { data: org } = await supabase
      .from("organizations")
      .select("owner_id")
      .eq("id", data.organizationId)
      .maybeSingle();
    const { data: sub } = await supabase
      .from("subscriptions")
      .select(
        "plan, status, billing_cycle, seats, current_period_end, cancel_at_period_end, trial_end",
      )
      .eq("user_id", org?.owner_id ?? context.userId)
      .maybeSingle();
    const { count } = await supabase
      .from("organization_members")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", data.organizationId)
      .eq("status", "active");
    return { ok: true as const, subscription: sub ?? null, activeMembers: count ?? 0 };
  });

// ---------------------------------------------------------------------------
// Invitations par lien signé (migration 20260825000002)
//
// Le lien porte un jeton aléatoire de 32 octets. Il est à usage unique, expire
// au bout de 7 jours et peut être révoqué. Il ne suffit pas à lui seul :
// l'acceptation vérifie aussi que le compte connecté porte bien l'adresse
// invitée, et qu'elle est confirmée.
//
// Comme l'envoi d'e-mails n'est pas encore branché (email_outbox n'est vidée
// par personne), le lien est renvoyé à l'appelant pour qu'il le transmette
// lui-même — WhatsApp, SMS, ce qu'il veut.
// ---------------------------------------------------------------------------

export const createInviteLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        organizationId: uuid,
        email: z.string().email().max(180),
        role: roleSchema.default("member"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: res, error } = await supabase.rpc("create_org_invitation", {
      _org: data.organizationId,
      _email: data.email,
      _role: data.role,
    });

    if (error) {
      // Les messages viennent de la base et sont des codes stables, pas du
      // texte destiné à l'utilisateur : l'interface les traduit.
      const m = error.message ?? "";
      if (m.includes("NOT_AUTHORIZED")) return { ok: false as const, error: "NOT_AUTHORIZED" };
      if (m.includes("ALREADY_MEMBER")) return { ok: false as const, error: "ALREADY_MEMBER" };
      if (m.includes("INVALID_EMAIL")) return { ok: false as const, error: "INVALID_EMAIL" };
      if (m.includes("INVALID_ROLE")) return { ok: false as const, error: "INVALID_ROLE" };
      if (m.includes("PLAN_LIMIT_SEATS")) return { ok: false as const, error: "PLAN_LIMIT_SEATS" };
      return { ok: false as const, error: m };
    }

    const invite = res as {
      id: string;
      email: string;
      role: string;
      token: string;
      expires_at: string;
    };

    await logOrg(
      supabase,
      data.organizationId,
      context.userId,
      "member_invited",
      "member",
      invite.id,
      {
        email: invite.email,
        role: invite.role,
      },
    );

    return { ok: true as const, invite };
  });

export const revokeInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ memberId: uuid, organizationId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: done, error } = await supabase.rpc("revoke_org_invitation", {
      _member_id: data.memberId,
    });
    if (error) return { ok: false as const, error: error.message };
    await logOrg(
      supabase,
      data.organizationId,
      context.userId,
      "invite_revoked",
      "member",
      data.memberId,
      {},
    );
    return { ok: true as const, revoked: done === true };
  });

/** Lecture publique d'une invitation — appelée avant connexion. */
export const peekInvite = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ token: z.string().min(16).max(128) }).parse(d))
  .handler(async ({ data }) => {
    const { createClient } = await import("@supabase/supabase-js");
    const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
    const key =
      process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
    if (!url || !key) return { valid: false as const, reason: "NOT_CONFIGURED" };

    const anon = createClient(url, key);
    const { data: res, error } = await anon.rpc("peek_org_invitation", { _token: data.token });
    if (error) return { valid: false as const, reason: "NOT_FOUND" };
    return res as
      | {
          valid: true;
          organization_name: string;
          role: string;
          email_hint: string;
          expires_at: string;
        }
      | { valid: false; reason: string };
  });

export const acceptInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ token: z.string().min(16).max(128) }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: res, error } = await supabase.rpc("accept_org_invitation", {
      _token: data.token,
    });
    if (error) return { ok: false as const, reason: error.message };
    return res as { ok: boolean; reason?: string; organization_id?: string };
  });

/** Sièges consommés et restants — alimente le compteur de l'écran d'équipe. */
export const seatUsage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: res, error } = await supabase.rpc("org_seat_usage", {
      _org: data.organizationId,
    });
    if (error) return null;
    return res as {
      plan: string;
      limit: number | null;
      used: number;
      remaining: number | null;
      can_invite: boolean;
    };
  });

/* -------------------------- ownership transfer ----------------------------- */
/**
 * organizations.owner_id était « write-once ». Trois conséquences : la
 * suppression du compte du propriétaire effaçait l'organisation entière par
 * CASCADE, une organisation dont le propriétaire partait devenait orpheline, et
 * la facturation restait attachée à un abonnement que plus personne ne
 * contrôlait. La migration 20260826000002 ouvre un chemin unique et journalisé.
 *
 * Toute la validation vit dans la RPC (SECURITY DEFINER) : l'écran d'équipe
 * écrit directement via supabase-js, donc un contrôle ici seul serait
 * contournable.
 */

/** À qui la propriété peut-elle être transmise ? Propriétaire uniquement. */
export const ownershipTargets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: rows, error } = await supabase.rpc("eligible_ownership_targets", {
      _org: data.organizationId,
    });
    if (error) return [];
    return (rows ?? []) as Array<{
      member_id: string;
      user_id: string;
      email: string | null;
      role: string;
      joined_at: string | null;
    }>;
  });

/** Ce que le transfert va changer — en particulier que la facturation suit. */
export const previewTransfer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid, memberId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: res, error } = await supabase.rpc("preview_ownership_transfer", {
      _org: data.organizationId,
      _member_id: data.memberId,
    });
    if (error) return null;
    return res as {
      ok: boolean;
      reason?: string;
      target_email: string | null;
      target_role: string;
      current_plan: string;
      members: number;
      agendas: number;
      teams: number;
      billing_follows: boolean;
      target_has_business: boolean;
    };
  });

export const transferOwnership = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid, memberId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: res, error } = await supabase.rpc("transfer_org_ownership", {
      _org: data.organizationId,
      _member_id: data.memberId,
    });
    if (error) return { ok: false as const, error: error.message };
    const out = res as { ok: boolean; reason?: string; new_owner_email?: string };
    if (!out?.ok) return { ok: false as const, error: out?.reason ?? "UNKNOWN" };
    return { ok: true as const, newOwnerEmail: out.new_owner_email ?? null };
  });

/* ------------------- analytics & journal, versions exploitables ------------- */
/**
 * L'écran appelait teamAnalytics() puis faisait
 * `.filter(([, v]) => typeof v === "number")` : `per_member` et
 * `activity_series` sont des TABLEAUX, donc calculés à chaque chargement puis
 * jetés avant affichage. Et organizationActivity() renvoyait des lignes brutes
 * dont l'écran n'utilisait que `action` et `created_at`.
 */

export const teamAnalyticsRange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        organizationId: uuid,
        from: z.string().length(10),
        to: z.string().length(10),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    if (!(await hasOrgPermission(supabase, data.organizationId, context.userId, "analytics.view")))
      return null;
    const { data: res, error } = await supabase.rpc("org_team_analytics_range", {
      _org: data.organizationId,
      _from: data.from,
      _to: data.to,
    });
    if (error) return null;
    return res as {
      from: string;
      to: string;
      members: number;
      tasks_total: number;
      tasks_completed: number;
      tasks_pending: number;
      tasks_overdue: number;
      tasks_unassigned: number;
      per_member: {
        user_id: string;
        display_name: string | null;
        role: string;
        assigned: number;
        completed: number;
        overdue: number;
        completion_rate: number;
      }[];
      activity_series: { day: string; created: number; completed: number }[];
    };
  });

export const activityFeed = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        organizationId: uuid,
        actor: uuid.optional(),
        action: z.string().max(60).optional(),
        before: z.string().optional(),
        limit: z.number().int().min(1).max(200).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    if (!(await hasOrgPermission(supabase, data.organizationId, context.userId, "activity.view")))
      return { rows: [], next_before: null, count: 0 };
    const { data: res, error } = await supabase.rpc("org_activity_feed", {
      _org: data.organizationId,
      _actor: data.actor ?? null,
      _action: data.action ?? null,
      _from: null,
      _before: data.before ?? null,
      _limit: data.limit ?? 50,
    });
    if (error) return { rows: [], next_before: null, count: 0 };
    return res as {
      rows: {
        id: string;
        action: string;
        target_type: string | null;
        target_id: string | null;
        metadata: Record<string, string | number | boolean | null> | null;
        created_at: string;
        actor_id: string | null;
        actor_name: string;
        actor_email: string | null;
      }[];
      next_before: string | null;
      count: number;
    };
  });

export const activityFilters = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as AnyClient;
    const { data: res, error } = await supabase.rpc("org_activity_filters", {
      _org: data.organizationId,
    });
    if (error) return { actions: [], actors: [] };
    return res as { actions: string[]; actors: { id: string; name: string }[] };
  });
