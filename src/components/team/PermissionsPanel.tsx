import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Info, KeyRound, Loader2, Save, ShieldCheck } from "lucide-react";
import {
  agendaAccessOverview,
  explainAccess,
  listAgendaPermissions,
  setAgendaAccess,
} from "@/lib/teams.functions";
import { listMembers, listSharedAgendas } from "@/lib/organizations.functions";
import { PERMISSION_GROUPS, ROLE_PRESETS, type PermissionKey } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

type Explained = {
  ok: boolean;
  reason?: string;
  org_role: string;
  team_name: string | null;
  is_platform_owner: boolean;
  grant: string[];
  permissions: { module: string; perm: string; granted: boolean; source: string | null }[];
};

type Member = {
  id: string;
  user_id: string | null;
  email: string | null;
  display_name: string | null;
  role: string;
  status: string;
};

/** D'où vient un droit — le mot que l'administrateur doit pouvoir lire. */
const SOURCE_LABEL: Record<string, string> = {
  platform_owner: "platform owner",
  grant: "granted here",
  wildcard: "covered by a module wildcard",
  scope: "implied by the team-wide scope",
};
const sourceText = (s: string | null) =>
  !s ? "" : s.startsWith("org_role:") ? `from their ${s.slice(9)} role` : (SOURCE_LABEL[s] ?? s);

/**
 * Matrice des permissions, par membre et par agenda.
 *
 * Ce qu'elle affichait avant : PERMISSION_GROUPS, un tableau écrit à la main en
 * React, coché selon le contenu brut de agenda_permissions. Ce que la base
 * répond réellement passe par has_agenda_perm() — et les deux divergeaient :
 *
 *   • un `manager` d'organisation apparaissait avec « 0 permission » alors
 *     qu'il en a 76 via has_org_min_role ;
 *   • `events.*` n'affichait aucune coche sur `events.delete_all` ;
 *   • `tasks.view_all` n'affichait rien sur `tasks.view`.
 *
 * Désormais l'état de chaque ligne vient de explain_member_access(), qui
 * interroge les mêmes fonctions que la RLS. Les cases restent modifiables —
 * elles écrivent le grant — mais ce qui est accordé AUTREMENT est montré, non
 * modifiable ici, et étiqueté de sa provenance.
 */
export function PermissionsPanel({ organizationId }: { organizationId: string }) {
  const membersFn = useServerFn(listMembers);
  const agendasFn = useServerFn(listSharedAgendas);
  const grantsFn = useServerFn(listAgendaPermissions);
  const explainFn = useServerFn(explainAccess);
  const overviewFn = useServerFn(agendaAccessOverview);
  const saveFn = useServerFn(setAgendaAccess);
  const qc = useQueryClient();

  // Avant, la liste des membres venait de listTeams() : quiconque n'était dans
  // AUCUNE équipe était invisible ici, donc impossible à autoriser.
  const members = useQuery({
    queryKey: ["org", organizationId, "members"],
    queryFn: () => membersFn({ data: { organizationId } }),
  });
  const agendas = useQuery({
    queryKey: ["org", organizationId, "agendas"],
    queryFn: () => agendasFn({ data: { organizationId } }),
  });
  const grants = useQuery({
    queryKey: ["org", organizationId, "grants"],
    queryFn: () => grantsFn({ data: { organizationId } }),
  });

  const memberRows = useMemo(
    () =>
      (((members.data as { members?: Member[] } | undefined)?.members ?? []) as Member[]).filter(
        (m) => m.user_id && m.status === "active",
      ),
    [members.data],
  );
  // useMemo : sans lui le tableau est recréé à chaque rendu et l'effet qui
  // sélectionne l'agenda par défaut se redéclenche en boucle.
  const agendaRows = useMemo(
    () => (agendas.data as { agendas?: { id: string; name: string }[] } | undefined)?.agendas ?? [],
    [agendas.data],
  );

  const [userId, setUserId] = useState<string>("");
  const [agendaId, setAgendaId] = useState<string>("");
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [showOverview, setShowOverview] = useState(false);

  useEffect(() => {
    if (!userId && memberRows.length) setUserId(memberRows[0].user_id ?? "");
  }, [memberRows, userId]);
  useEffect(() => {
    if (!agendaId && agendaRows.length) setAgendaId(agendaRows[0].id);
  }, [agendaRows, agendaId]);

  const explained = useQuery({
    queryKey: ["org", organizationId, "explain", userId, agendaId],
    queryFn: () => explainFn({ data: { organizationId, userId, agendaId } }),
    enabled: !!userId && !!agendaId,
  });
  const info = explained.data as Explained | null | undefined;

  const overview = useQuery({
    queryKey: ["org", organizationId, "overview", agendaId],
    queryFn: () => overviewFn({ data: { organizationId, agendaId } }),
    enabled: showOverview && !!agendaId,
  });

  // Les cases reflètent le GRANT stocké — c'est lui qu'on modifie ici.
  useEffect(() => {
    if (info?.ok) setSelected(info.grant ?? []);
  }, [info]);

  const member = memberRows.find((m) => m.user_id === userId) ?? null;
  const byPerm = useMemo(() => {
    const map = new Map<string, { granted: boolean; source: string | null }>();
    (info?.permissions ?? []).forEach((p) =>
      map.set(p.perm, { granted: p.granted, source: p.source }),
    );
    return map;
  }, [info]);

  const toggle = (key: PermissionKey, on: boolean) =>
    setSelected((prev) =>
      on ? Array.from(new Set([...prev, key])) : prev.filter((p) => p !== key),
    );

  const save = async () => {
    if (!member || !agendaId) return;
    setSaving(true);
    const res = (await saveFn({
      data: {
        organizationId,
        agendaId,
        email: member.email ?? undefined,
        userId: member.user_id ?? undefined,
        permissions: selected,
      },
    })) as { ok?: boolean };
    setSaving(false);
    if (!res?.ok) return toast.error("Could not save these permissions.");
    toast.success(selected.length ? "Permissions updated" : "Access removed");
    qc.invalidateQueries({ queryKey: ["org", organizationId] });
  };

  if (members.isLoading || agendas.isLoading) {
    return <p className="text-sm text-muted-foreground">Loading permissions…</p>;
  }
  if (!memberRows.length || !agendaRows.length) {
    return (
      <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
        Add at least one member and one shared agenda first, then assign access here.
      </p>
    );
  }

  const grantedCount = (info?.permissions ?? []).filter((p) => p.granted).length;
  // Un rôle qui accorde déjà tout rend les cases sans effet : le dire plutôt
  // que laisser cocher dans le vide.
  const roleCoversAll =
    !!info?.ok && (info.is_platform_owner || ["owner", "admin"].includes(info.org_role));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="perm-member">Member</Label>
          <select
            id="perm-member"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            {memberRows.map((m) => (
              <option key={m.id} value={m.user_id ?? ""}>
                {(m.display_name ?? m.email) + " · " + m.role}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="perm-agenda">Shared agenda</Label>
          <select
            id="perm-agenda"
            value={agendaId}
            onChange={(e) => setAgendaId(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            {agendaRows.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Le résumé qui manquait : ce que cette personne peut RÉELLEMENT faire. */}
      {explained.isLoading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Reading effective access…
        </p>
      ) : info?.ok ? (
        <div className="rounded-xl border border-border bg-muted/40 p-3 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="size-4 text-primary" />
            <span className="font-medium">{grantedCount} effective permission(s)</span>
            <Badge variant="outline">{info.org_role}</Badge>
            {info.team_name && <Badge variant="outline">{info.team_name}</Badge>}
            {info.is_platform_owner && <Badge>platform owner</Badge>}
          </p>
          {roleCoversAll && (
            <p className="mt-1.5 flex items-start gap-1.5 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              Their role already grants everything on this organization's agendas — the checkboxes
              below cannot restrict it. Change their role to limit access.
            </p>
          )}
        </div>
      ) : info?.reason ? (
        <p className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm">
          {info.reason === "NOT_A_MEMBER"
            ? "This person is no longer a member of the organization."
            : "This agenda does not belong to this organization."}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Presets:</span>
        {(["manager", "employee", "viewer"] as const).map((r) => (
          <Button
            key={r}
            size="sm"
            variant="outline"
            onClick={() => setSelected([...ROLE_PRESETS[r]])}
          >
            {r}
          </Button>
        ))}
        <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
          Clear (no access)
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          onClick={() => setShowOverview((v) => !v)}
        >
          {showOverview ? "Hide" : "Who can access this agenda?"}
        </Button>
      </div>

      {/* La question d'un audit : qui voit cet agenda, et à quel titre. */}
      {showOverview && (
        <div className="overflow-hidden rounded-xl border border-border">
          <table className="w-full text-sm">
            <tbody>
              {(overview.data ?? []).map((r) => (
                <tr key={r.user_id} className="border-b border-border/60 last:border-0">
                  <td className="px-3 py-2">{r.display_name ?? r.email}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{r.org_role}</td>
                  <td className="px-3 py-2 text-xs">
                    {r.can_edit ? "view + edit" : r.can_view ? "view only" : "no access"}
                  </td>
                  <td className="px-3 py-2 text-right text-xs text-muted-foreground">
                    {r.explicit_grants > 0 ? `${r.explicit_grants} granted here` : "via role"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {PERMISSION_GROUPS.map((g) => (
          <fieldset key={g.module} className="rounded-xl border border-border p-3">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {g.label}
            </legend>
            <div className="space-y-2 pt-1">
              {g.permissions.map((p) => {
                const eff = byPerm.get(p.key);
                // Accordé par autre chose que la coche : on le montre comme
                // accordé, sans laisser croire qu'on peut le décocher ici.
                const elsewhere =
                  !!eff?.granted &&
                  !!eff.source &&
                  eff.source !== "grant" &&
                  !selected.includes(p.key);
                return (
                  <label key={p.key} className="flex items-start gap-2 text-sm">
                    <Checkbox
                      checked={selected.includes(p.key) || elsewhere}
                      disabled={elsewhere}
                      onCheckedChange={(v) => toggle(p.key, v === true)}
                      aria-label={p.label}
                      className="mt-0.5"
                    />
                    <span className={elsewhere ? "text-muted-foreground" : undefined}>
                      {p.label}
                      {elsewhere && (
                        <span className="block text-[11px]">{sourceText(eff!.source)}</span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={save} disabled={saving} className="gap-1.5">
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          Save permissions
        </Button>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <KeyRound className="size-3.5" />
          {selected.length} granted here · {grantedCount} effective
        </p>
      </div>
    </div>
  );
}
