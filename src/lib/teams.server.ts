/**
 * Server-only helpers for Business teams and granular agenda permissions.
 * Every check runs through the caller's RLS-scoped client, so the database
 * remains the final authority.
 */
import {
  ALL_PERMISSIONS,
  hasPermission,
  isPermissionKey,
  orgRoleGrants,
  type PermissionKey,
} from "./permissions";

type AnyClient = any;

export const ORG_RANK = { member: 1, manager: 2, admin: 3, owner: 4 } as const;
export type OrgRole = keyof typeof ORG_RANK;

export const orgRoleOf = async (
  supabase: AnyClient,
  org: string,
  userId: string,
): Promise<OrgRole | null> => {
  const { data } = await supabase
    .from("organization_members")
    .select("role")
    .eq("organization_id", org)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  return (data?.role ?? null) as OrgRole | null;
};

export const requireOrgRole = async (
  supabase: AnyClient,
  org: string,
  userId: string,
  min: OrgRole,
) => {
  const role = await orgRoleOf(supabase, org, userId);
  if (!role || ORG_RANK[role] < ORG_RANK[min]) throw new Error("NOT_AUTHORIZED");
  return role;
};

/** Authoritative permission check for one agenda (DB SECURITY DEFINER function). */
export const checkAgendaPerm = async (
  supabase: AnyClient,
  agendaId: string,
  userId: string,
  perm: PermissionKey,
): Promise<boolean> => {
  const { data } = await supabase.rpc("has_agenda_perm", {
    _agenda: agendaId,
    _user: userId,
    _perm: perm,
  });
  return data === true;
};

export const requireAgendaPerm = async (
  supabase: AnyClient,
  agendaId: string,
  userId: string,
  perm: PermissionKey,
) => {
  if (!(await checkAgendaPerm(supabase, agendaId, userId, perm))) throw new Error("NOT_AUTHORIZED");
};

/**
 * True when the caller may perform `perm` somewhere inside the organization.
 *
 * Trois niveaux, dans l'ordre :
 *   1. owner / admin  → illimité dans leur organisation ;
 *   2. rôle d'organisation → ce que ORG_ROLE_BASELINE accorde d'office
 *      (c'est la ligne qui manquait : `manager` tombait auparavant dans le
 *      cas 3 et se retrouvait traité exactement comme un simple membre,
 *      alors que la RLS lui accordait déjà de vrais droits) ;
 *   3. grants par agenda → le cas du membre restreint.
 *
 * Ce n'est qu'un filtre d'interface et de confort : la RLS reste l'autorité.
 * Mais quand les deux divergent, l'utilisateur voit un écran qui refuse ce que
 * la base autorise — ou l'inverse — et ne peut pas savoir lequel a raison.
 */
export const hasOrgPermission = async (
  supabase: AnyClient,
  org: string,
  userId: string,
  perm: PermissionKey,
): Promise<boolean> => {
  const role = await orgRoleOf(supabase, org, userId);
  if (!role) return false;
  if (ORG_RANK[role] >= ORG_RANK.admin) return true;
  if (orgRoleGrants(role, perm)) return true;
  const { data } = await supabase
    .from("agenda_permissions")
    .select("permissions")
    .eq("organization_id", org)
    .eq("user_id", userId);
  return (data ?? []).some((row: any) => hasPermission(row.permissions ?? [], perm));
};

export const requireOrgPermission = async (
  supabase: AnyClient,
  org: string,
  userId: string,
  perm: PermissionKey,
) => {
  if (!(await hasOrgPermission(supabase, org, userId, perm))) throw new Error("NOT_AUTHORIZED");
};

/** Keeps only real permission keys — never trust the client payload. */
export const sanitizePermissions = (input: unknown): PermissionKey[] => {
  if (!Array.isArray(input)) return [];
  const out = input.filter((v): v is string => typeof v === "string").filter(isPermissionKey);
  return Array.from(new Set(out)) as PermissionKey[];
};

export const EVERY_PERMISSION = ALL_PERMISSIONS;

export const logOrgAction = async (
  supabase: AnyClient,
  org: string,
  actor: string,
  action: string,
  targetType?: string | null,
  targetId?: string | null,
  metadata?: Record<string, unknown>,
) => {
  await supabase.from("organization_activity_logs").insert({
    organization_id: org,
    actor_id: actor,
    action,
    target_type: targetType ?? null,
    target_id: targetId ?? null,
    metadata: metadata ?? null,
  });
};
