import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Plus, Shield, Trash2, UserPlus, Users2 } from "lucide-react";
import {
  addTeamMember,
  createTeam,
  deleteTeam,
  listTeams,
  previewTeamDeletion,
  previewTeamMemberRemoval,
  removeTeamMember,
  setTeamMemberRole,
} from "@/lib/teams.functions";
import { ConfirmDestructive } from "@/components/team/ConfirmDestructive";
import { type TeamRole } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

/**
 * Rôles d'ÉQUIPE. Ce sont des PRÉRÉGLAGES de départ, pas des droits en soi.
 *
 * Ce que le rôle fait réellement : il est stocké dans team_members.role et
 * sert de point de départ dans l'onglet Permissions. Il n'accorde AUCUN accès
 * par lui-même — addTeamMember() n'écrit aucun grant. Tant que l'admin n'a pas
 * validé les permissions, la personne ne voit rien.
 *
 * L'interface affichait « manager / employee / viewer / custom » en brut, ce
 * qui laissait croire que choisir « manager » donnait le contrôle. On dit
 * désormais ce qu'il en est, et « custom » disparaît de la liste : ce n'était
 * pas un choix mais l'ÉTAT d'une personne dont les permissions ont été
 * ajustées à la main. Le proposer à l'ajout revenait à offrir un rôle qui ne
 * faisait rien du tout.
 */
const ROLES = [
  { value: "manager" as TeamRole, label: "Manager", hint: "Full control over the team's agendas" },
  { value: "employee" as TeamRole, label: "Employee", hint: "Create and complete work" },
  { value: "viewer" as TeamRole, label: "Viewer", hint: "Read-only" },
];

/** Teams inside a Business organization, with per-team member roles. */
export function TeamsPanel({ organizationId }: { organizationId: string }) {
  const listFn = useServerFn(listTeams);
  const createFn = useServerFn(createTeam);
  const deleteFn = useServerFn(deleteTeam);
  const addFn = useServerFn(addTeamMember);
  const roleFn = useServerFn(setTeamMemberRole);
  const removeFn = useServerFn(removeTeamMember);
  const qc = useQueryClient();
  const [inviteTeam, setInviteTeam] = useState<string | null>(null);
  // Deux actions irréversibles qui se déclenchaient jusqu'ici au premier clic.
  const previewDeleteFn = useServerFn(previewTeamDeletion);
  const previewRemoveFn = useServerFn(previewTeamMemberRemoval);
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);
  const [toRemove, setToRemove] = useState<{ id: string; label: string } | null>(null);

  const teamsQuery = useQuery({
    queryKey: ["org", organizationId, "teams"],
    queryFn: () => listFn({ data: { organizationId } }),
  });
  const teams = ((teamsQuery.data as any)?.teams ?? []) as any[];
  const refresh = () => qc.invalidateQueries({ queryKey: ["org", organizationId] });

  const create = useMutation({
    mutationFn: (name: string) => createFn({ data: { organizationId, name } }),
    onSuccess: (res: any) => {
      if (!res?.ok) return toast.error("Could not create the team.");
      toast.success("Team created");
      refresh();
    },
  });

  return (
    <div className="space-y-4">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const name = String(new FormData(form).get("name") ?? "").trim();
          if (name.length < 2) return;
          create.mutate(name);
          form.reset();
        }}
      >
        <Input
          name="name"
          placeholder="Team name (Sales, Finance, Operations…)"
          required
          maxLength={60}
        />
        <Button type="submit" disabled={create.isPending} className="gap-1.5">
          {create.isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Plus className="size-4" />
          )}{" "}
          Create team
        </Button>
      </form>

      {teamsQuery.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading teams…</p>
      ) : !teams.length ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          No teams yet. Create one, then invite people and give them access to specific agendas
          only.
        </p>
      ) : (
        <ul className="space-y-3">
          {teams.map((t) => (
            <li key={t.id} className="rounded-xl border border-border p-4">
              <div className="flex items-center gap-2">
                <Users2 className="size-4 text-primary" />
                <p className="font-medium">{t.name}</p>
                <span className="text-xs text-muted-foreground">{t.members.length} member(s)</span>
                <div className="ml-auto flex items-center gap-1">
                  <Dialog
                    open={inviteTeam === t.id}
                    onOpenChange={(o) => setInviteTeam(o ? t.id : null)}
                  >
                    <DialogTrigger asChild>
                      <Button size="sm" variant="outline" className="gap-1.5">
                        <UserPlus className="size-4" /> Add member
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Add a member to {t.name}</DialogTitle>
                      </DialogHeader>
                      <form
                        className="space-y-3"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget as HTMLFormElement);
                          const res: any = await addFn({
                            data: {
                              organizationId,
                              teamId: t.id,
                              email: String(f.get("email")),
                              role: String(f.get("role")) as TeamRole,
                            },
                          });
                          if (!res?.ok) return toast.error(res?.error === "INVITE_TO_ORGANIZATION_FIRST" ? "Invite this person from Members first, then add them to the team." : "Could not add this member.");
                          toast.success("Member added — they keep their own account");
                          setInviteTeam(null);
                          refresh();
                        }}
                      >
                        <div className="grid gap-2">
                          <Label htmlFor={`email-${t.id}`}>Email</Label>
                          <Input id={`email-${t.id}`} name="email" type="email" required />
                          <p className="text-xs text-muted-foreground">
                            They sign in with their own individual account and only see what you
                            assign.
                          </p>
                        </div>
                        <div className="grid gap-2">
                          <Label htmlFor={`role-${t.id}`}>Role</Label>
                          <select
                            id={`role-${t.id}`}
                            name="role"
                            defaultValue="employee"
                            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                          >
                            {ROLES.map((r) => (
                              <option key={r.value} value={r.value}>
                                {r.label}
                              </option>
                            ))}
                          </select>
                          <p className="text-xs text-muted-foreground">
                            A starting preset, not access on its own — grant the agendas in the
                            Permissions tab. Until you do, they see nothing.
                          </p>
                        </div>
                        <DialogFooter>
                          <Button type="submit">Add member</Button>
                        </DialogFooter>
                      </form>
                    </DialogContent>
                  </Dialog>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete team ${t.name}`}
                    onClick={() => setToDelete({ id: t.id, name: t.name })}
                  >
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </div>
              </div>

              {t.members.length > 0 && (
                <ul className="mt-3 divide-y divide-border/60 rounded-lg border border-border/60">
                  {t.members.map((m: any) => (
                    <li key={m.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <span className="truncate">{m.display_name ?? m.email}</span>
                      <span className="text-xs text-muted-foreground">
                        {m.user_id ? "active" : "invited"}
                      </span>
                      <select
                        aria-label={`Role of ${m.email ?? "member"}`}
                        value={m.role}
                        onChange={async (e) => {
                          await roleFn({
                            data: {
                              organizationId,
                              teamMemberId: m.id,
                              role: e.target.value as TeamRole,
                            },
                          });
                          refresh();
                        }}
                        className="ml-auto h-8 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        {ROLES.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                        {/* Une personne dont les permissions ont été ajustées
                            à la main : état réel, non proposé à la sélection. */}
                        {m.role === "custom" && <option value="custom">Custom</option>}
                      </select>
                      {/* Afficher « N perms » ici comptait les permissions du
                          PRÉRÉGLAGE, pas celles réellement accordées — un
                          chiffre rassurant et faux. */}
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Remove member"
                        onClick={() =>
                          setToRemove({
                            id: m.id,
                            label: m.display_name ?? m.email ?? "this member",
                          })
                        }
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDestructive
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete team ${toDelete?.name ?? ""}?`}
        confirmLabel="Delete team"
        loadConsequences={async () => {
          if (!toDelete) return null;
          const p = (await previewDeleteFn({
            data: { organizationId, teamId: toDelete.id },
          })) as { found?: boolean; members?: number; grants?: number; agendas?: number } | null;
          if (!p?.found) return null;
          const out: string[] = [];
          if (p.members) out.push(`${p.members} member${p.members > 1 ? "s" : ""} leave this team`);
          if (p.grants)
            out.push(
              `${p.grants} agenda access${p.grants > 1 ? "es" : ""} revoked across ${p.agendas} agenda${(p.agendas ?? 0) > 1 ? "s" : ""}`,
            );
          out.push("People keep their organization account and their own agendas.");
          return out;
        }}
        onConfirm={async () => {
          if (!toDelete) return;
          const res = (await deleteFn({
            data: { organizationId, teamId: toDelete.id },
          })) as { ok?: boolean; error?: string; grantsRevoked?: number };
          if (!res?.ok) {
            const why: Record<string, string> = {
              NOT_AUTHORIZED: "You need the admin role to delete a team.",
              NOT_FOUND: "That team no longer exists.",
            };
            toast.error(why[res?.error ?? ""] ?? "Could not delete the team.");
          } else {
            toast.success(
              res.grantsRevoked
                ? `Team deleted — ${res.grantsRevoked} agenda access revoked`
                : "Team deleted",
            );
          }
          refresh();
        }}
      />

      <ConfirmDestructive
        open={toRemove !== null}
        onOpenChange={(o) => !o && setToRemove(null)}
        title={`Remove ${toRemove?.label ?? ""} from this team?`}
        confirmLabel="Remove"
        loadConsequences={async () => {
          if (!toRemove) return null;
          const p = (await previewRemoveFn({
            data: { organizationId, teamMemberId: toRemove.id },
          })) as {
            found?: boolean;
            grants?: number;
            team_name?: string | null;
            is_pending?: boolean;
          } | null;
          if (!p?.found) return null;
          const out: string[] = [];
          if (p.is_pending) out.push("Their pending invitation to this team is cancelled.");
          if (p.grants)
            out.push(
              `${p.grants} agenda access${p.grants > 1 ? "es" : ""} granted through ${p.team_name ?? "this team"} revoked`,
            );
          out.push("They stay a member of the organization.");
          return out;
        }}
        onConfirm={async () => {
          if (!toRemove) return;
          const res = (await removeFn({
            data: { organizationId, teamMemberId: toRemove.id },
          })) as { ok?: boolean; error?: string };
          if (!res?.ok) toast.error("Could not remove that member.");
          else toast.success("Removed from team");
          refresh();
        }}
      />

      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <Shield className="mt-0.5 size-3.5 shrink-0" />
        Members never see the whole organization: access is granted agenda by agenda in the
        Permissions tab, and enforced by the database.
      </p>
    </div>
  );
}
