/**
 * Granular Business permissions.
 *
 * A permission is a `module.action` string stored in
 * `public.agenda_permissions.permissions` (per member, per shared agenda).
 *
 * Wildcards mirror the database function `public.perm_satisfied`:
 *   - `*`            → full access (organization owner/admin, platform owner)
 *   - `module.*`     → every action of that module
 *   - `x.action_all` → the team-wide scope, which also implies `x.action`
 *
 * Scope: an action without suffix is the **own** scope (rows the member created
 * or that are assigned to them). The `_all` suffix extends it to the whole
 * team/organization. The same catalog is used by the UI and by the database so
 * a member can never see one answer in the interface and another one from the
 * backend.
 */

export type PermissionModule =
  | "agenda"
  | "shared"
  | "events"
  | "tasks"
  | "reminders"
  | "revenue"
  | "expenses"
  | "purchases"
  | "transfers"
  | "analytics"
  | "reports"
  | "ai"
  | "team"
  | "activity";

export type PermissionKey = `${PermissionModule}.${string}`;

export interface PermissionGroup {
  module: PermissionModule;
  label: string;
  permissions: { key: PermissionKey; label: string }[];
}

/** Standard View / Create / Edit / Delete (+ own vs team scope) for a data module. */
const crud = (
  module: PermissionModule,
  noun: string,
  opts: { scoped?: boolean; exportable?: boolean } = { scoped: true },
): PermissionGroup["permissions"] => {
  const rows: PermissionGroup["permissions"] = [
    { key: `${module}.view`, label: `View own ${noun}` },
    { key: `${module}.create`, label: `Create ${noun}` },
    { key: `${module}.edit`, label: `Edit own ${noun}` },
    { key: `${module}.delete`, label: `Delete own ${noun}` },
  ];
  if (opts.scoped !== false) {
    rows.splice(1, 0, { key: `${module}.view_all`, label: `View team ${noun}` });
    rows.push(
      { key: `${module}.edit_all`, label: `Edit team ${noun}` },
      { key: `${module}.delete_all`, label: `Delete team ${noun}` },
    );
  }
  if (opts.exportable) rows.push({ key: `${module}.export`, label: `Export ${noun}` });
  rows.push({ key: `${module}.*`, label: `Full ${noun} access` });
  return rows;
};

export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    module: "agenda",
    label: "Agenda",
    permissions: [
      { key: "agenda.view", label: "View agenda" },
      { key: "agenda.edit", label: "Edit agenda" },
      { key: "agenda.delete", label: "Delete agenda" },
      { key: "agenda.share", label: "Share agenda / manage access" },
      { key: "agenda.manage_members", label: "Manage agenda members" },
      { key: "agenda.*", label: "Full agenda access" },
    ],
  },
  {
    module: "shared",
    label: "Shared agendas",
    permissions: [
      { key: "shared.view", label: "View shared agendas" },
      { key: "shared.create", label: "Create shared agendas" },
      { key: "shared.manage_access", label: "Manage shared access" },
      { key: "shared.*", label: "Full shared-agenda access" },
    ],
  },
  { module: "events", label: "Events", permissions: crud("events", "events") },
  {
    module: "tasks",
    label: "Tasks",
    permissions: [
      ...crud("tasks", "tasks").slice(0, -1),
      { key: "tasks.assign", label: "Assign tasks" },
      { key: "tasks.complete", label: "Complete own tasks" },
      { key: "tasks.complete_all", label: "Complete team tasks" },
      { key: "tasks.*", label: "Full task access" },
    ],
  },
  {
    module: "reminders",
    label: "Reminders & notifications",
    permissions: crud("reminders", "reminders"),
  },
  {
    module: "revenue",
    label: "Revenue",
    permissions: crud("revenue", "revenue", { scoped: true, exportable: true }),
  },
  {
    module: "expenses",
    label: "Expenses",
    permissions: crud("expenses", "expenses", { scoped: true, exportable: true }),
  },
  {
    module: "purchases",
    label: "Purchases",
    permissions: crud("purchases", "purchases", { scoped: true, exportable: true }),
  },
  {
    module: "transfers",
    label: "Transfers",
    permissions: crud("transfers", "transfers", { scoped: true, exportable: true }),
  },
  {
    module: "analytics",
    label: "Analytics",
    permissions: [
      { key: "analytics.view", label: "View analytics" },
      { key: "analytics.export", label: "Export analytics" },
      { key: "analytics.*", label: "Full analytics access" },
    ],
  },
  {
    module: "reports",
    label: "Reports & exports",
    permissions: [
      { key: "reports.view", label: "View reports" },
      { key: "reports.export", label: "Export reports (PDF / Excel / CSV)" },
      { key: "reports.*", label: "Full report access" },
    ],
  },
  {
    module: "ai",
    label: "AI",
    permissions: [
      { key: "ai.use", label: "Use AI assistance" },
      { key: "ai.*", label: "Full AI access" },
    ],
  },
  {
    module: "team",
    label: "Team management",
    permissions: [
      { key: "team.view", label: "View team" },
      { key: "team.add_members", label: "Add members" },
      { key: "team.remove_members", label: "Remove members" },
      { key: "team.manage_permissions", label: "Manage member permissions" },
      { key: "team.settings", label: "Team settings" },
      { key: "team.*", label: "Full team access" },
    ],
  },
  {
    module: "activity",
    label: "Activity",
    permissions: [
      { key: "activity.view", label: "View activity history" },
      { key: "activity.export", label: "Export activity" },
      { key: "activity.*", label: "Full activity access" },
    ],
  },
];

export const ALL_PERMISSIONS: PermissionKey[] = PERMISSION_GROUPS.flatMap((g) =>
  g.permissions.map((p) => p.key),
);

const KNOWN = new Set<string>([...ALL_PERMISSIONS, "*"]);
export const isPermissionKey = (v: string): v is PermissionKey => KNOWN.has(v);

/** Team roles are presets — the owner/admin can still customize every permission. */
export type TeamRole = "manager" | "employee" | "viewer" | "custom";

export const ROLE_PRESETS: Record<Exclude<TeamRole, "custom">, PermissionKey[]> = {
  manager: [
    "agenda.view",
    "agenda.edit",
    "agenda.share",
    "agenda.manage_members",
    "shared.view",
    "events.*",
    "tasks.*",
    "reminders.*",
    "analytics.view",
    "reports.view",
    "reports.export",
    "team.view",
    "activity.view",
  ],
  employee: [
    "agenda.view",
    "shared.view",
    "events.view",
    "events.view_all",
    "events.create",
    "events.edit",
    "tasks.view",
    "tasks.view_all",
    "tasks.create",
    "tasks.edit",
    "tasks.complete",
    "reminders.view",
    "reminders.create",
  ],
  viewer: ["agenda.view", "shared.view", "events.view_all", "tasks.view_all", "reminders.view"],
};

/**
 * Ce qu'un rôle d'ORGANISATION accorde d'office, sans grant par agenda.
 *
 * À ne pas confondre avec ROLE_PRESETS ci-dessus, qui concerne les rôles
 * d'ÉQUIPE (manager/employee/viewer). Les deux systèmes sont disjoints :
 * `org_role` vit dans organization_members, `TeamRole` dans team_members.
 *
 * Pourquoi cette table existe
 * ---------------------------
 * `manager` était un rôle fantôme. La base lui donnait de vrais pouvoirs —
 * has_org_min_role(..., 'manager') autorise la création et la modification des
 * agendas partagés, des événements et des permissions d'agenda (migrations
 * 20260816173729:234-267, 20260816180239:19, 20260817010647:15) — mais
 * hasOrgPermission() (teams.server.ts) coupait à `>= admin`, si bien qu'un
 * manager retombait sur le même chemin qu'un simple membre : il lui fallait un
 * grant explicite par agenda.
 *
 * Conséquence concrète, visible à l'écran : un manager pouvait CRÉER un agenda
 * partagé (la RLS le permet) puis ne plus le VOIR, parce que `shared.view`
 * renvoyait false et que l'onglet était masqué. Il créait dans le vide.
 *
 * La règle de partage : `manager` gère le TRAVAIL (agendas, événements, tâches,
 * analytics de son périmètre) ; `admin` gère les PERSONNES (inviter, retirer,
 * changer les rôles) ; `owner` gère l'ARGENT (facturation, suppression de
 * l'organisation). C'est cette frontière qui justifie l'existence du palier
 * BUSINESS face à PRO : une hiérarchie, pas seulement plus de sièges.
 */
export const ORG_ROLE_BASELINE: Record<string, PermissionKey[]> = {
  // owner et admin sont illimités dans leur organisation ; ils ne passent pas
  // par cette table (hasOrgPermission court-circuite avant).
  manager: [
    "agenda.view",
    "agenda.edit",
    "agenda.share",
    "agenda.manage_members",
    "shared.view",
    "shared.create",
    "shared.manage_access",
    "events.*",
    "tasks.*",
    "reminders.*",
    "analytics.view",
    "reports.view",
    "team.view",
    "activity.view",
  ],
  // `member` n'obtient rien d'office : son accès vient exclusivement des
  // grants par agenda que l'admin lui attribue. C'est le comportement actuel,
  // écrit noir sur blanc plutôt que déduit d'un `else`.
  member: [],
};

/** Le rôle d'organisation accorde-t-il `perm` sans grant par agenda ? */
export const orgRoleGrants = (
  role: string | null | undefined,
  perm: PermissionKey | string,
): boolean => {
  if (!role) return false;
  if (role === "owner" || role === "admin") return true;
  return hasPermission(ORG_ROLE_BASELINE[role] ?? [], perm);
};

/**
 * Effective check against a permission list — mirrors `public.perm_satisfied`.
 * `*` = unrestricted, `module.*` = whole module, `x.action_all` implies `x.action`.
 */
export const hasPermission = (
  permissions: readonly string[] | null | undefined,
  key: PermissionKey | string,
): boolean => {
  if (!permissions?.length || !key) return false;
  if (permissions.includes("*")) return true;
  if (permissions.includes(key)) return true;
  const moduleWildcard = `${key.split(".")[0]}.*`;
  if (permissions.includes(moduleWildcard)) return true;
  return permissions.includes(`${key}_all`);
};

/** Does the member have at least one permission in this module? */
export const hasModuleAccess = (
  permissions: readonly string[] | null | undefined,
  module: PermissionModule,
): boolean =>
  !!permissions?.some((p) => p === "*" || p === `${module}.*` || p.startsWith(`${module}.`));
