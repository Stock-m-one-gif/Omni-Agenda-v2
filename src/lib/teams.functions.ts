/**
 * Business teams, member agenda assignment and granular permissions.
 * Thin server-function wrappers — logic lives in ./teams.server.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPermission, ORG_ROLE_BASELINE } from "./permissions";
import { z } from "zod";
import {
  hasOrgPermission,
  logOrgAction,
  orgRoleOf,
  requireOrgPermission,
  requireOrgRole,
  sanitizePermissions,
} from "./teams.server";

const uuid = z.string().uuid();
const teamRole = z.enum(["manager", "employee", "viewer", "custom"]);

/* --------------------------------- teams ---------------------------------- */

export const listTeams = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    if (!(await orgRoleOf(supabase, data.organizationId, context.userId))) return { ok: false as const, teams: [] };
    // Members need an explicit "team.view" grant to see the roster.
    if (!(await hasOrgPermission(supabase, data.organizationId, context.userId, "team.view")))
      return { ok: false as const, teams: [] };
    const { data: teams } = await supabase
      .from("teams")
      .select("*")
      .eq("organization_id", data.organizationId)
      .order("created_at", { ascending: true });
    const { data: members } = await supabase
      .from("team_members")
      .select("*")
      .eq("organization_id", data.organizationId);
    const ids = (members ?? []).map((m: any) => m.user_id).filter(Boolean);
    const { data: profiles } = ids.length
      ? await supabase.from("profiles").select("id, display_name").in("id", ids)
      : { data: [] as any[] };
    return {
      ok: true as const,
      teams: (teams ?? []).map((t: any) => ({
        ...t,
        members: (members ?? [])
          .filter((m: any) => m.team_id === t.id)
          .map((m: any) => ({
            ...m,
            display_name: profiles?.find((p: any) => p.id === m.user_id)?.display_name ?? null,
          })),
      })),
    };
  });

export const createTeam = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({
      organizationId: uuid,
      name: z.string().trim().min(2).max(60),
      description: z.string().max(200).optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    try {
      await requireOrgRole(supabase, data.organizationId, context.userId, "admin");
    } catch {
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    }
    const { data: team, error } = await supabase
      .from("teams")
      .insert({
        organization_id: data.organizationId,
        name: data.name,
        description: data.description ?? null,
        created_by: context.userId,
      })
      .select()
      .single();
    if (error) return { ok: false as const, error: error.message };
    await logOrgAction(supabase, data.organizationId, context.userId, "team_created", "team", team.id, {
      name: team.name,
    });
    return { ok: true as const, team };
  });

export const updateTeam = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({
      organizationId: uuid,
      teamId: uuid,
      name: z.string().trim().min(2).max(60).optional(),
      description: z.string().max(200).optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    try {
      await requireOrgRole(supabase, data.organizationId, context.userId, "admin");
    } catch {
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    }
    const patch: Record<string, unknown> = {};
    if (data.name) patch['name'] = data.name;
    if (data.description !== undefined) patch['description'] = data.description;
    const { error } = await supabase
      .from("teams")
      .update(patch)
      .eq("id", data.teamId)
      .eq("organization_id", data.organizationId);
    if (error) return { ok: false as const, error: error.message };
    await logOrgAction(supabase, data.organizationId, context.userId, "team_updated", "team", data.teamId, patch);
    return { ok: true as const };
  });

export const deleteTeam = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid, teamId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    // Passe par delete_team() (migration 20260826000004). Un simple DELETE sur
    // `teams` laissait les accès en place : agenda_permissions.team_id est en
    // ON DELETE SET NULL, donc le grant survivait avec team_id = NULL et
    // has_agenda_perm() renvoyait encore true. L'ex-équipier gardait l'agenda,
    // sans apparaître dans aucune équipe.
    const { data: res, error } = await supabase.rpc("delete_team", {
      _org: data.organizationId,
      _team: data.teamId,
    });
    if (error) return { ok: false as const, error: error.message };
    const out = res as { ok: boolean; reason?: string; grants_revoked?: number; members_removed?: number };
    if (!out?.ok) return { ok: false as const, error: out?.reason ?? "UNKNOWN" };
    return {
      ok: true as const,
      grantsRevoked: out.grants_revoked ?? 0,
      membersRemoved: out.members_removed ?? 0,
    };
  });

/** Ce que la suppression d'une équipe va détruire — alimente la confirmation. */
export const previewTeamDeletion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid, teamId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    const { data: res, error } = await supabase.rpc("preview_team_deletion", {
      _org: data.organizationId,
      _team: data.teamId,
    });
    if (error) return null;
    return res as {
      found: boolean; name: string; members: number; grants: number; agendas: number;
    };
  });

/** Ce que le retrait d'une personne d'une équipe va lui coûter. */
export const previewTeamMemberRemoval = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid, teamMemberId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    const { data: res, error } = await supabase.rpc("preview_team_member_removal", {
      _org: data.organizationId,
      _member: data.teamMemberId,
    });
    if (error) return null;
    return res as {
      found: boolean; email: string | null; role: string; team_name: string | null;
      is_pending: boolean; grants: number;
    };
  });

/* ------------------------------ team members ------------------------------- */

/** Invite (or attach) a person to a team. The invitation is linked to their own account. */
export const addTeamMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({
      organizationId: uuid,
      teamId: uuid,
      email: z.string().email().max(180),
      role: teamRole.default("employee"),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    try {
      await requireOrgPermission(supabase, data.organizationId, context.userId, "team.add_members");
    } catch {
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    }
    const email = data.email.toLowerCase();

    // Organization membership first (individual account, individual identity).
    const { data: existing } = await supabase
      .from("organization_members")
      .select("id, user_id, email")
      .eq("organization_id", data.organizationId)
      .ilike("email", email)
      .maybeSingle();

    let member = existing;
    if (!member) {
      const { data: inserted, error } = await supabase
        .from("organization_members")
        .insert({
          organization_id: data.organizationId,
          email,
          role: "member",
          status: "invited",
          invited_by: context.userId,
          invited_at: new Date().toISOString(),
        })
        .select("id, user_id, email")
        .single();
      if (error) return { ok: false as const, error: error.message };
      member = inserted;
    }

    const { error: tmError } = await supabase.from("team_members").upsert(
      {
        team_id: data.teamId,
        organization_id: data.organizationId,
        member_id: member.id,
        user_id: member.user_id ?? null,
        email,
        role: data.role,
      },
      { onConflict: "team_id,member_id" },
    );
    if (tmError) return { ok: false as const, error: tmError.message };

    await logOrgAction(supabase, data.organizationId, context.userId, "member_invited", "team", data.teamId, {
      email,
      role: data.role,
    });
    return { ok: true as const, memberId: member.id };
  });

export const setTeamMemberRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ organizationId: uuid, teamMemberId: uuid, role: teamRole }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    try {
      await requireOrgPermission(supabase, data.organizationId, context.userId, "team.manage_permissions");
    } catch {
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    }
    const { error } = await supabase
      .from("team_members")
      .update({ role: data.role })
      .eq("id", data.teamMemberId)
      .eq("organization_id", data.organizationId);
    if (error) return { ok: false as const, error: error.message };
    await logOrgAction(supabase, data.organizationId, context.userId, "role_changed", "team_member", data.teamMemberId, {
      role: data.role,
    });
    return { ok: true as const };
  });

export const removeTeamMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid, teamMemberId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    try {
      await requireOrgPermission(supabase, data.organizationId, context.userId, "team.remove_members");
    } catch {
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    }
    const { data: row } = await supabase
      .from("team_members")
      .select("user_id, email, team_id")
      .eq("id", data.teamMemberId)
      .eq("organization_id", data.organizationId)
      .maybeSingle();
    const { error } = await supabase
      .from("team_members")
      .delete()
      .eq("id", data.teamMemberId)
      .eq("organization_id", data.organizationId);
    if (error) return { ok: false as const, error: error.message };
    // Revoke every agenda grant that belonged to this team assignment.
    if (row) {
      let q = supabase
        .from("agenda_permissions")
        .delete()
        .eq("organization_id", data.organizationId)
        .eq("team_id", row.team_id);
      q = row.user_id ? q.eq("user_id", row.user_id) : q.ilike("email", row.email ?? "");
      await q;
    }
    await logOrgAction(supabase, data.organizationId, context.userId, "member_removed", "team_member", data.teamMemberId);
    return { ok: true as const };
  });

/* --------------------------- agenda permissions ---------------------------- */

export const listAgendaPermissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    try {
      await requireOrgPermission(supabase, data.organizationId, context.userId, "team.manage_permissions");
    } catch {
      return { ok: false as const, grants: [] };
    }
    const { data: grants } = await supabase
      .from("agenda_permissions")
      .select("*")
      .eq("organization_id", data.organizationId);
    return { ok: true as const, grants: grants ?? [] };
  });

/** Grant / replace the permission set of one member on one shared agenda. */
export const setAgendaAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({
      organizationId: uuid,
      agendaId: uuid,
      teamId: uuid.optional(),
      email: z.string().email().max(180).optional(),
      userId: uuid.optional(),
      permissions: z.array(z.string()).max(64),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    try {
      await requireOrgPermission(supabase, data.organizationId, context.userId, "team.manage_permissions");
    } catch {
      return { ok: false as const, error: "NOT_AUTHORIZED" };
    }
    if (!data.email && !data.userId) return { ok: false as const, error: "MEMBER_REQUIRED" };

    // The agenda must belong to this organization.
    const { data: agenda } = await supabase
      .from("agendas")
      .select("id, organization_id, name")
      .eq("id", data.agendaId)
      .maybeSingle();
    if (!agenda || agenda.organization_id !== data.organizationId)
      return { ok: false as const, error: "AGENDA_NOT_IN_ORG" };

    let permissions = sanitizePermissions(data.permissions);
    const email = data.email?.toLowerCase() ?? null;

    // A delegate (non owner/admin) can never grant more than they hold themselves.
    const delegateRole = await orgRoleOf(supabase, data.organizationId, context.userId);
    if (delegateRole && delegateRole !== "owner" && delegateRole !== "admin") {
      const { data: mine } = await supabase
        .from("agenda_permissions")
        .select("permissions")
        .eq("agenda_id", data.agendaId)
        .eq("user_id", context.userId)
        .maybeSingle();
      const own = (mine?.permissions ?? []) as string[];
      permissions = permissions.filter((p) => hasPermission(own, p));
    }

    let userId = data.userId ?? null;
    if (!userId && email) {
      const { data: m } = await supabase
        .from("organization_members")
        .select("user_id")
        .eq("organization_id", data.organizationId)
        .ilike("email", email)
        .maybeSingle();
      userId = m?.user_id ?? null;
    }

    const existingQuery = supabase
      .from("agenda_permissions")
      .select("id")
      .eq("agenda_id", data.agendaId)
      .eq("organization_id", data.organizationId);
    const { data: existing } = userId
      ? await existingQuery.eq("user_id", userId).maybeSingle()
      : await existingQuery.ilike("email", email ?? "").maybeSingle();

    if (!permissions.length) {
      if (existing) await supabase.from("agenda_permissions").delete().eq("id", existing.id);
      await logOrgAction(supabase, data.organizationId, context.userId, "agenda_access_removed", "agenda", data.agendaId, {
        email, user_id: userId,
      });
      return { ok: true as const, removed: true };
    }

    const payload = {
      organization_id: data.organizationId,
      agenda_id: data.agendaId,
      team_id: data.teamId ?? null,
      user_id: userId,
      email,
      permissions,
      granted_by: context.userId,
    };
    const { error } = existing
      ? await supabase.from("agenda_permissions").update(payload).eq("id", existing.id)
      : await supabase.from("agenda_permissions").insert(payload);
    if (error) return { ok: false as const, error: error.message };

    await logOrgAction(
      supabase,
      data.organizationId,
      context.userId,
      existing ? "permission_updated" : "agenda_assigned",
      "agenda",
      data.agendaId,
      { email, user_id: userId, permissions },
    );
    return { ok: true as const };
  });

/** The signed-in member's own scope: which agendas and which permissions. */
export const myAccessScope = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const supabase = context.supabase as any;
    const { data: owner } = await supabase.rpc("is_platform_owner", { _user_id: context.userId });
    if (owner === true) {
      return { isPlatformOwner: true as const, isOrgAdmin: true, restricted: false, grants: [] as any[] };
    }
    // Attach any invitation that was sent to this email address.
    await supabase.rpc("claim_org_invitations");
    const { data: memberships } = await supabase
      .from("organization_members")
      .select("organization_id, role, status")
      .eq("user_id", context.userId)
      .eq("status", "active");
    const rows = memberships ?? [];
    const isOrgAdmin = rows.some((m: any) => m.role === "owner" || m.role === "admin");
    const { data: grants } = await supabase
      .from("agenda_permissions")
      .select("agenda_id, organization_id, team_id, permissions")
      .eq("user_id", context.userId);

    // Ce que les rôles d'organisation accordent d'office, en plus des grants
    // par agenda. Sans cela l'interface masquait au `manager` des onglets que
    // le serveur (hasOrgPermission) et la RLS lui autorisent — il créait un
    // agenda partagé puis ne le voyait plus.
    const roleBaseline = Array.from(
      new Set(
        rows.flatMap((m: any) => ORG_ROLE_BASELINE[m.role as string] ?? []),
      ),
    ) as string[];

    return {
      isPlatformOwner: false as const,
      isOrgAdmin,
      /** true when the user is an organization member without admin rights */
      restricted: !isOrgAdmin && rows.length > 0,
      memberships: rows,
      grants: grants ?? [],
      /** Permissions dues au rôle d'organisation, indépendantes de tout agenda. */
      roleBaseline,
    };
  });

/* ------------------------- explication des permissions --------------------- */
/**
 * L'onglet Permissions affichait ~90 cases construites depuis PERMISSION_GROUPS,
 * un tableau écrit à la main en React. La vérité vit dans has_agenda_perm() et
 * ses appelées. Rien ne garantissait que les deux disent la même chose — et
 * elles ne le disaient pas : un `manager` d'organisation apparaissait avec
 * « 0 permission » alors qu'il en a 76 par son rôle.
 *
 * Ces deux fonctions interrogent la base plutôt que de la deviner.
 */

export const explainAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ organizationId: uuid, userId: uuid, agendaId: uuid }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    const { data: res, error } = await supabase.rpc("explain_member_access", {
      _org: data.organizationId,
      _user: data.userId,
      _agenda: data.agendaId,
    });
    if (error) return null;
    return res as {
      ok: boolean;
      reason?: string;
      org_role: string;
      team_name: string | null;
      is_platform_owner: boolean;
      grant: string[];
      permissions: {
        module: string;
        perm: string;
        granted: boolean;
        source: string | null;
      }[];
    };
  });

/** Qui a accès à cet agenda, et à quel titre — la question d'un audit. */
export const agendaAccessOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ organizationId: uuid, agendaId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    const supabase = context.supabase as any;
    const { data: res, error } = await supabase.rpc("agenda_access_overview", {
      _org: data.organizationId,
      _agenda: data.agendaId,
    });
    if (error) return [];
    return (res ?? []) as {
      user_id: string;
      email: string | null;
      display_name: string | null;
      org_role: string;
      can_view: boolean;
      can_edit: boolean;
      explicit_grants: number;
    }[];
  });
