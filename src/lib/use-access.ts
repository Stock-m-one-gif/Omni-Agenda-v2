import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { myAccessScope } from "@/lib/teams.functions";
import {
  hasModuleAccess,
  hasPermission,
  type PermissionKey,
  type PermissionModule,
} from "@/lib/permissions";

/**
 * The signed-in user's effective scope.
 *
 * - Platform owner: unrestricted, no plan/billing concepts apply.
 * - Organization owner/admin: unrestricted inside their own organization.
 * - Team member: only the shared agendas granted to them, with the exact
 *   permissions the admin assigned. UI gating only — RLS enforces the truth.
 *
 * When a member is restricted, unauthorized features must be **hidden**, not
 * rendered disabled.
 */
export const useAccessScope = () => {
  const fn = useServerFn(myAccessScope);
  const q = useQuery({
    queryKey: ["access", "scope"],
    queryFn: () => fn(),
    staleTime: 30_000,
    retry: false,
  });
  const data = q.data as any;

  const grants: any[] = data?.grants ?? [];
  // Permissions dues au rôle d'organisation (ex. `manager`), valables partout
  // et sans grant par agenda. Le serveur applique la même table.
  const roleBaseline: string[] = data?.roleBaseline ?? [];
  const unrestricted =
    data?.isPlatformOwner === true || data?.isOrgAdmin === true || !data?.restricted;

  /** Permissions on one agenda (empty when none). */
  const permsFor = (agendaId: string | null | undefined) =>
    (grants.find((x) => x.agenda_id === agendaId)?.permissions ?? []) as string[];

  return {
    loading: q.isLoading,
    isPlatformOwner: data?.isPlatformOwner === true,
    isOrgAdmin: data?.isOrgAdmin === true,
    restricted: data?.restricted === true,
    /** Owner / admin / plain personal user: no member restrictions apply. */
    unrestricted,
    grants,
    /** Agenda ids explicitly shared with this member (empty when unrestricted). */
    allowedAgendaIds: grants.map((g) => g.agenda_id as string),
    /** Can the user perform `perm` on `agendaId`? */
    can: (agendaId: string | null | undefined, perm: PermissionKey | string) => {
      if (unrestricted) return true;
      if (hasPermission(roleBaseline, perm)) return true;
      return hasPermission(permsFor(agendaId), perm);
    },
    /** Can the user perform `perm` on at least one agenda? Used to hide navigation. */
    canAnywhere: (perm: PermissionKey | string) => {
      if (unrestricted) return true;
      if (hasPermission(roleBaseline, perm)) return true;
      return grants.some((g) => hasPermission(g.permissions, perm));
    },
    /** Does the member have any access at all to a module? Used to hide sections. */
    moduleAnywhere: (module: PermissionModule) => {
      if (unrestricted) return true;
      if (hasModuleAccess(roleBaseline, module)) return true;
      return grants.some((g) => hasModuleAccess(g.permissions, module));
    },
    /** Full permission list for an agenda. */
    permissionsFor: (agendaId: string) =>
      unrestricted ? ["*"] : Array.from(new Set([...roleBaseline, ...permsFor(agendaId)])),
    refetch: q.refetch,
  };
};
