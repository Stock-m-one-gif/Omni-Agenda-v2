import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { InviteLinkShare } from "@/components/team/InviteLinkShare";
import { ConfirmRemoveMember } from "@/components/team/ConfirmRemoveMember";
import {
  TransferOwnership,
  type TransferPreview,
  type TransferTarget,
} from "@/components/team/TransferOwnership";
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Building2,
  Crown,
  Loader2,
  Mail,
  Plus,
  ListChecks,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import {
  changeMemberRole,
  createInviteLink,
  createOrganization,
  listMembers,
  previewRemoval,
  seatUsage,
  ownershipTargets,
  previewTransfer,
  transferOwnership,
  listShareableAgendas,
  listSharedAgendas,
  myOrganizations,
  organizationActivity,
  organizationBilling,
  removeMember,
  shareExistingAgendas,
  teamAnalytics,
  unshareAgenda,
  previewUnshare,
  autoShareForMember,
} from "@/lib/organizations.functions";
import { useSubscription } from "@/lib/subscription";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAccessScope } from "@/lib/use-access";
import { TeamsPanel } from "@/components/team/TeamsPanel";
import { TasksPanel } from "@/components/team/TasksPanel";
import { ConfirmDestructive } from "@/components/team/ConfirmDestructive";
import { AnalyticsPanel } from "@/components/team/AnalyticsPanel";
import { ActivityPanel } from "@/components/team/ActivityPanel";
import { PermissionsPanel } from "@/components/team/PermissionsPanel";
import { BRAND_NAME, pageTitle } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/team")({
  ssr: false,
  head: () => ({
    meta: [
      { title: pageTitle("Team & Organization") },
      {
        name: "description",
        content: "Manage your organization, members, roles, shared agendas and team productivity.",
      },
      { property: "og:title", content: pageTitle("Team & Organization") },
      {
        property: "og:description",
        content: `Organizations, roles, shared agendas and team analytics in ${BRAND_NAME}.`,
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: TeamPage,
});

/**
 * Les trois rôles attribuables. `owner` n'y figure pas : il ne s'attribue pas,
 * il se transmet (bouton « Transfer ownership »).
 *
 * La frontière, telle qu'elle est réellement appliquée par ORG_ROLE_BASELINE
 * et par la RLS : manager = le TRAVAIL, admin = les PERSONNES,
 * owner = l'ARGENT. Sans ces libellés, un admin choisissait « manager » dans
 * une liste déroulante sans savoir ce qu'il accordait.
 */
const ROLES = [
  { value: "member", label: "Member", hint: "Only the agendas shared with them" },
  {
    value: "manager",
    label: "Manager",
    hint: "Shared agendas, events, tasks and analytics — cannot invite or remove people",
  },
  { value: "admin", label: "Admin", hint: "Everything, plus inviting and removing members" },
] as const;

function TeamPage() {
  const { plan, isPlatformOwner, loading } = useSubscription();
  const orgsFn = useServerFn(myOrganizations);
  const createOrgFn = useServerFn(createOrganization);
  const qc = useQueryClient();
  const [orgId, setOrgId] = useState<string | null>(null);

  const orgsQuery = useQuery({ queryKey: ["orgs"], queryFn: () => orgsFn() });
  const orgs = ((orgsQuery.data as any)?.organizations ?? []) as any[];

  useEffect(() => {
    if (!orgId && orgs.length) setOrgId(orgs[0].id);
  }, [orgs, orgId]);

  const createMutation = useMutation({
    mutationFn: (name: string) => createOrgFn({ data: { name } }),
    onSuccess: (res: any) => {
      if (!res?.ok) return toast.error("Organizations require the Business plan.");
      toast.success("Organization created");
      qc.invalidateQueries({ queryKey: ["orgs"] });
    },
  });

  const allowed = isPlatformOwner || plan === "business";

  return (
    <div className="min-h-svh bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-4 sm:px-6">
          <Button asChild variant="ghost" size="icon" aria-label="Back to agenda">
            <Link to="/app">
              <ArrowLeft className="size-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-semibold">Team & organization</h1>
            <p className="text-sm text-muted-foreground">
              Members, roles, shared agendas and team analytics.
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </div>
        ) : !allowed ? (
          <section className="rounded-2xl border border-primary/30 bg-primary/5 p-6 text-center">
            <Building2 className="mx-auto size-8 text-primary" />
            <h2 className="mt-3 text-lg font-semibold">Teams are a Business feature</h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              Create an organization, invite your team, share agendas, assign tasks and follow team
              productivity.
            </p>
            <Button asChild className="mt-4">
              <Link to="/pricing">See Business plan</Link>
            </Button>
          </section>
        ) : !orgs.length ? (
          <section className="rounded-2xl border border-border p-6">
            <h2 className="text-base font-semibold">Create your organization</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              One organization groups your members, shared agendas and team tasks.
            </p>
            <form
              className="mt-4 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const name = new FormData(e.currentTarget).get("name");
                if (name) createMutation.mutate(String(name));
              }}
            >
              <Input name="name" placeholder="Acme Inc." required maxLength={80} />
              <Button type="submit" disabled={createMutation.isPending} className="gap-1.5">
                <Plus className="size-4" /> Create
              </Button>
            </form>
          </section>
        ) : (
          <OrganizationPanel orgs={orgs} orgId={orgId} setOrgId={setOrgId} />
        )}
      </main>
    </div>
  );
}

function OrganizationPanel({
  orgs,
  orgId,
  setOrgId,
}: {
  orgs: any[];
  orgId: string | null;
  setOrgId: (v: string) => void;
}) {
  const membersFn = useServerFn(listMembers);
  const inviteFn = useServerFn(createInviteLink);
  const seatFn = useServerFn(seatUsage);
  // Lien fraîchement créé : affiché tant que la boîte de dialogue reste ouverte.
  const [freshInvite, setFreshInvite] = useState<{
    link: string;
    email: string;
    expiresAt: string | null;
  } | null>(null);
  const [seats, setSeats] = useState<{
    used: number;
    limit: number | null;
    can_invite: boolean;
  } | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteRole, setInviteRole] = useState<string>("member");
  const previewFn = useServerFn(previewRemoval);
  // Membre en attente de confirmation de retrait.
  const [toRemove, setToRemove] = useState<{ id: string; label: string } | null>(null);
  // Transfert de propriété : owner_id était write-once — supprimer le compte
  // du propriétaire effaçait l'organisation entière par CASCADE.
  const targetsFn = useServerFn(ownershipTargets);
  const previewTransferFn = useServerFn(previewTransfer);
  const transferFn = useServerFn(transferOwnership);
  const [transferOpen, setTransferOpen] = useState(false);
  const roleFn = useServerFn(changeMemberRole);
  const removeFn = useServerFn(removeMember);
  const agendasFn = useServerFn(listSharedAgendas);
  const shareableFn = useServerFn(listShareableAgendas);
  const shareFn = useServerFn(shareExistingAgendas);
  const unshareFn = useServerFn(unshareAgenda);
  const billingFn = useServerFn(organizationBilling);
  const qc = useQueryClient();
  const id = orgId ?? orgs[0].id;
  const current = orgs.find((o) => o.id === id) ?? orgs[0];

  const members = useQuery({
    queryKey: ["org", id, "members"],
    queryFn: () => membersFn({ data: { organizationId: id } }),
  });
  const agendas = useQuery({
    queryKey: ["org", id, "agendas"],
    queryFn: () => agendasFn({ data: { organizationId: id } }),
  });
  const billing = useQuery({
    queryKey: ["org", id, "billing"],
    queryFn: () => billingFn({ data: { organizationId: id } }),
  });
  const shareable = useQuery({
    queryKey: ["org", id, "shareable"],
    queryFn: () => shareableFn({ data: { organizationId: id } }),
  });
  const [pickAgendas, setPickAgendas] = useState<string[]>([]);
  // Le retrait d'un agenda partait au premier clic : il supprime pourtant TOUS
  // les accès de l'agenda et repasse ses événements en personnel.
  const previewUnshareFn = useServerFn(previewUnshare);
  const autoShareFn = useServerFn(autoShareForMember);
  const [toUnshare, setToUnshare] = useState<{ id: string; name: string } | null>(null);

  const access = useAccessScope();
  const rows = ((members.data as any)?.members ?? []) as any[];
  const canManage = ["owner", "admin"].includes(current.role);
  // Seul le propriétaire transfère. Un admin qui pourrait le faire se
  // nommerait lui-même : ce serait une prise de contrôle, pas un transfert.
  const isOwner = current.role === "owner";
  const targets = useQuery({
    queryKey: ["org", id, "transfer-targets"],
    queryFn: () => targetsFn({ data: { organizationId: id } }),
    enabled: isOwner,
  });
  // Members only see the modules they were granted — unauthorized tabs are hidden.
  const showTeams = canManage || access.canAnywhere("team.view");
  const showPermissions = canManage || access.canAnywhere("team.manage_permissions");
  const showAgendas = canManage || access.canAnywhere("shared.view");
  const showAnalytics = canManage || access.canAnywhere("analytics.view");
  const showActivity = canManage || access.canAnywhere("activity.view");
  // Tout membre voit « mes tâches » ; seul manager+ répartit le travail.
  const canAssign = canManage || current.role === "manager";

  const refresh = () => qc.invalidateQueries({ queryKey: ["org", id] });

  return (
    <div className="space-y-5">
      {orgs.length > 1 && (
        <select
          aria-label="Select organization"
          value={id}
          onChange={(e) => setOrgId(e.target.value)}
          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
        >
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      )}

      <Tabs defaultValue="members">
        <TabsList className="flex-wrap">
          <TabsTrigger value="members" className="gap-1.5">
            <Users className="size-4" /> Members
          </TabsTrigger>
          <TabsTrigger value="tasks" className="gap-1.5">
            <ListChecks className="size-4" /> Tasks
          </TabsTrigger>
          {showTeams && (
            <TabsTrigger value="teams" className="gap-1.5">
              <Users className="size-4" /> Teams
            </TabsTrigger>
          )}
          {showPermissions && (
            <TabsTrigger value="permissions" className="gap-1.5">
              <ShieldCheck className="size-4" /> Permissions
            </TabsTrigger>
          )}
          {showAgendas && (
            <TabsTrigger value="agendas" className="gap-1.5">
              <Building2 className="size-4" /> Shared agendas
            </TabsTrigger>
          )}
          {showAnalytics && (
            <TabsTrigger value="analytics" className="gap-1.5">
              <BarChart3 className="size-4" /> Team analytics
            </TabsTrigger>
          )}
          {showActivity && (
            <TabsTrigger value="activity" className="gap-1.5">
              <Activity className="size-4" /> Activity
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="tasks" className="pt-4">
          <TasksPanel organizationId={id} canAssign={canAssign} />
        </TabsContent>

        {showTeams && (
          <TabsContent value="teams" className="pt-4">
            <TeamsPanel organizationId={id} />
          </TabsContent>
        )}

        {showPermissions && (
          <TabsContent value="permissions" className="pt-4">
            <PermissionsPanel organizationId={id} />
          </TabsContent>
        )}

        <TabsContent value="members" className="space-y-4 pt-4">
          {canManage && (
            <div className="flex items-center gap-3">
              <Dialog
                open={inviteOpen}
                onOpenChange={(o) => {
                  setInviteOpen(o);
                  if (!o) {
                    setFreshInvite(null);
                    setInviteRole("member");
                  }
                  if (o) seatFn({ data: { organizationId: id } }).then((r: any) => setSeats(r));
                }}
              >
                <DialogTrigger asChild>
                  <Button size="sm" className="gap-1.5">
                    <Mail className="size-4" /> Invite member
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Invite a member</DialogTitle>
                  </DialogHeader>

                  {freshInvite ? (
                    <InviteLinkShare
                      link={freshInvite.link}
                      email={freshInvite.email}
                      organizationName={orgs.find((o) => o.id === id)?.name ?? "this organization"}
                      expiresAt={freshInvite.expiresAt}
                    />
                  ) : (
                    <form
                      className="space-y-3"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget as HTMLFormElement);
                        const res: any = await inviteFn({
                          data: {
                            organizationId: id,
                            email: String(f.get("email")),
                            role: String(f.get("role")) as any,
                          },
                        });
                        if (!res?.ok) {
                          const messages: Record<string, string> = {
                            PLAN_LIMIT_SEATS:
                              "Seat limit reached for your plan. Upgrade to invite more people.",
                            ALREADY_MEMBER: "This person is already a member.",
                            NOT_AUTHORIZED: "You need the admin role to invite.",
                            INVALID_EMAIL: "That email address looks invalid.",
                            INVALID_ROLE: "Ownership cannot be transferred by invitation.",
                          };
                          return toast.error(
                            messages[res?.error] ?? "Could not create the invitation.",
                          );
                        }
                        setFreshInvite({
                          link: `${window.location.origin}/invite/${res.invite.token}`,
                          email: res.invite.email,
                          expiresAt: res.invite.expires_at ?? null,
                        });
                        toast.success("Invitation link ready");
                        refresh();
                      }}
                    >
                      {seats && (
                        <p className="text-xs text-muted-foreground">
                          {seats.limit === null ? (
                            <>{seats.used} seat(s) used across your organizations · unlimited</>
                          ) : (
                            <>
                              {seats.used} of {seats.limit} seat{seats.limit > 1 ? "s" : ""} used across the billing account
                              {!seats.can_invite && " — add paid seats to invite more"}
                            </>
                          )}
                        </p>
                      )}
                      <div className="grid gap-2">
                        <Label htmlFor="email">Email</Label>
                        <Input id="email" name="email" type="email" required />
                      </div>
                      <div className="grid gap-2">
                        <Label htmlFor="role">Role</Label>
                        <select
                          id="role"
                          name="role"
                          value={inviteRole}
                          onChange={(e) => setInviteRole(e.target.value)}
                          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                        >
                          {ROLES.map((r) => (
                            <option key={r.value} value={r.value}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                        <p className="text-xs text-muted-foreground">
                          {ROLES.find((r) => r.value === inviteRole)?.hint}
                        </p>
                      </div>
                      <DialogFooter>
                        <Button type="submit" disabled={seats ? !seats.can_invite : false}>
                          Create invitation link
                        </Button>
                      </DialogFooter>
                    </form>
                  )}
                </DialogContent>
              </Dialog>

              {isOwner && (
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => setTransferOpen(true)}
                >
                  <Crown className="size-4" /> Transfer ownership
                </Button>
              )}
            </div>
          )}

          <div className="overflow-hidden rounded-xl border border-border">
            <table className="w-full text-sm">
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-medium">{m.display_name ?? m.email ?? "Member"}</p>
                      <p className="text-xs text-muted-foreground">{m.status}</p>
                    </td>
                    <td className="px-4 py-3">
                      {canManage && m.role !== "owner" ? (
                        <select
                          aria-label="Member role"
                          value={m.role}
                          onChange={async (e) => {
                            // Le résultat était jeté : en cas de refus RLS le
                            // sélecteur revenait à l'ancienne valeur sans un mot.
                            const res: any = await roleFn({
                              data: {
                                organizationId: id,
                                memberId: m.id,
                                role: e.target.value as any,
                              },
                            });
                            if (!res?.ok) {
                              toast.error(
                                res?.error === "NOT_AUTHORIZED"
                                  ? "You need the admin role to change roles."
                                  : "Could not change that role.",
                              );
                            } else {
                              toast.success("Role updated");
                            }
                            refresh();
                          }}
                          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                        >
                          {ROLES.map((r) => (
                            <option key={r.value} value={r.value}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <ShieldCheck className="size-3.5" /> {m.role}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-3">
                      {/* Un nouvel arrivant entre dans une organisation qui a
                          déjà des agendas partagés et n'en voit aucun tant
                          qu'un admin ne le rattache pas. */}
                      {canManage && m.user_id && m.role !== "owner" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-xs text-muted-foreground"
                          onClick={async () => {
                            const res = (await autoShareFn({
                              data: { organizationId: id, userId: m.user_id },
                            })) as { ok?: boolean; shared?: number };
                            if (!res?.ok) toast.error("Could not grant access.");
                            else if (!res.shared)
                              toast.info("They already have access to every shared agenda.");
                            else
                              toast.success(
                                `Read access granted to ${res.shared} shared agenda(s)`,
                              );
                            refresh();
                          }}
                        >
                          Grant agendas
                        </Button>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canManage && m.role !== "owner" && (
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
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {isOwner && (
            <TransferOwnership
              open={transferOpen}
              onOpenChange={setTransferOpen}
              targets={(targets.data ?? []) as TransferTarget[]}
              loadPreview={async (memberId) =>
                (await previewTransferFn({
                  data: { organizationId: id, memberId },
                })) as TransferPreview | null
              }
              onConfirm={async (memberId) => {
                const res = await transferFn({ data: { organizationId: id, memberId } });
                if (!res?.ok) {
                  const why: Record<string, string> = {
                    NOT_AUTHORIZED: "Only the owner can transfer the organization.",
                    TARGET_NOT_REGISTERED: "That person has not accepted their invitation yet.",
                    TARGET_NOT_ACTIVE: "That member is not active.",
                    TARGET_EMAIL_UNCONFIRMED: "That person has not confirmed their email yet.",
                    ALREADY_OWNER: "That person is already the owner.",
                    NOT_FOUND: "That member no longer exists.",
                  };
                  toast.error(why[res?.error] ?? "Could not transfer ownership.");
                } else {
                  toast.success(
                    `${("newOwnerEmail" in res ? res.newOwnerEmail : null) ?? "That member"} now owns this organization`,
                  );
                }
                // La propriété change le rôle de l'appelant : recharger la liste
                // des organisations, pas seulement celle des membres.
                qc.invalidateQueries({ queryKey: ["orgs"] });
                refresh();
              }}
            />
          )}

          <ConfirmRemoveMember
            open={toRemove !== null}
            onOpenChange={(o) => !o && setToRemove(null)}
            memberLabel={toRemove?.label ?? ""}
            loadPreview={async () =>
              toRemove
                ? ((await previewFn({
                    data: { organizationId: id, memberId: toRemove.id },
                  })) as any)
                : null
            }
            onConfirm={async () => {
              if (!toRemove) return;
              const res: any = await removeFn({
                data: { organizationId: id, memberId: toRemove.id },
              });
              if (!res?.ok) {
                const why: Record<string, string> = {
                  CANNOT_REMOVE_OWNER: "The organization owner cannot be removed.",
                  CANNOT_REMOVE_SELF: "You cannot remove yourself.",
                  NOT_FOUND: "That member no longer exists.",
                  NOT_AUTHORIZED: "You need the admin role to remove members.",
                };
                toast.error(why[res?.error] ?? "Could not remove that member.");
              } else {
                const bits = [
                  res.eventsUnassigned ? `${res.eventsUnassigned} task(s) unassigned` : null,
                  res.grantsRevoked ? `${res.grantsRevoked} access revoked` : null,
                ].filter(Boolean);
                toast.success(bits.length ? `Removed — ${bits.join(", ")}` : "Member removed");
              }
              refresh();
            }}
          />

          {(billing.data as any)?.ok && (
            <p className="text-xs text-muted-foreground">
              {/* Le Platform Owner n'est pas un client : afficher « free » à
                  côté d'un accès illimité laisse croire à une limite qui ne
                  s'applique pas à lui. */}
              {access.isPlatformOwner ? (
                <>
                  Platform owner · {(billing.data as any).activeMembers} active member(s) ·
                  unlimited seats
                </>
              ) : (
                <>
                  Billing: {(billing.data as any).subscription?.plan ?? "free"} ·{" "}
                  {(billing.data as any).activeMembers} active member(s) · seats{" "}
                  {(billing.data as any).subscription?.seats ?? 1}
                </>
              )}
            </p>
          )}
        </TabsContent>

        <TabsContent value="agendas" className="space-y-4 pt-4">
          {canManage && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Share one of your existing agendas with the organization — nothing new is created.
              </p>
              <form
                className="space-y-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!pickAgendas.length) return;
                  const res: any = await shareFn({
                    data: { organizationId: id, agendaIds: pickAgendas },
                  });
                  if (!res?.ok) return toast.error("Could not share those agendas.");
                  const results: any[] = res.results ?? [];
                  const failed = results.filter((r) => !r.shared);
                  if (failed.length) {
                    // Motifs réellement renvoyés par share_existing_agendas().
                    const why: Record<string, string> = {
                      NOT_OWNER: "you don't own",
                      ALREADY_SHARED: "already shared",
                      SHARED_ELSEWHERE: "shared with another organization",
                      NOT_FOUND: "no longer exist",
                    };
                    const detail = Object.entries(
                      failed.reduce<Record<string, number>>((acc, r) => {
                        acc[r.reason] = (acc[r.reason] ?? 0) + 1;
                        return acc;
                      }, {}),
                    )
                      .map(([reason, n]) => `${n} ${why[reason] ?? reason}`)
                      .join(", ");
                    toast.warning(`${failed.length} agenda(s) not shared — ${detail}.`);
                  }
                  if (results.length - failed.length > 0)
                    toast.success("Agendas shared with the organization");
                  setPickAgendas([]);
                  qc.invalidateQueries({ queryKey: ["agendas"] });
                  refresh();
                }}
              >
                <div className="space-y-1 rounded-md border border-input p-2">
                  {(((shareable.data as any)?.agendas ?? []) as any[]).length === 0 && (
                    <p className="px-1 py-1 text-xs text-muted-foreground">
                      No personal agendas available to share.
                    </p>
                  )}
                  {(((shareable.data as any)?.agendas ?? []) as any[]).map((a) => (
                    <label
                      key={a.id}
                      className="flex cursor-pointer items-center gap-2 px-1 py-1 text-sm"
                    >
                      <input
                        type="checkbox"
                        className="size-4 rounded border-input"
                        checked={pickAgendas.includes(a.id)}
                        onChange={(e) =>
                          setPickAgendas((prev) =>
                            e.target.checked ? [...prev, a.id] : prev.filter((x) => x !== a.id),
                          )
                        }
                      />
                      <span>{a.name}</span>
                    </label>
                  ))}
                </div>
                <Button type="submit" disabled={!pickAgendas.length} className="gap-1.5">
                  <Plus className="size-4" /> Share selected
                </Button>
              </form>
            </div>
          )}
          <ul className="space-y-2">
            {(((agendas.data as any)?.agendas ?? []) as any[]).map((a) => (
              <li
                key={a.id}
                className="flex items-center gap-3 rounded-xl border border-border px-4 py-3 text-sm"
              >
                <span className="size-3 rounded-full" style={{ background: a.color }} />
                <span className="font-medium">{a.name}</span>
                <span className="ml-auto text-xs text-muted-foreground">shared</span>
                {canManage && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-xs text-muted-foreground"
                    onClick={() => setToUnshare({ id: a.id, name: a.name })}
                  >
                    Unshare
                  </Button>
                )}
              </li>
            ))}
          </ul>

          <ConfirmDestructive
            open={toUnshare !== null}
            onOpenChange={(o) => !o && setToUnshare(null)}
            title={`Unshare ${toUnshare?.name ?? ""}?`}
            confirmLabel="Unshare"
            loadConsequences={async () => {
              if (!toUnshare) return null;
              const p = (await previewUnshareFn({
                data: { organizationId: id, agendaId: toUnshare.id },
              })) as {
                found?: boolean;
                grants?: number;
                events?: number;
                assigned?: number;
                owner_email?: string | null;
              } | null;
              if (!p?.found) return null;
              const out: string[] = [];
              if (p.grants)
                out.push(`${p.grants} member${p.grants > 1 ? "s" : ""} lose access to this agenda`);
              if (p.assigned)
                out.push(
                  `${p.assigned} assigned task${p.assigned > 1 ? "s" : ""} leave the organization`,
                );
              if (p.events)
                out.push(
                  `${p.events} event${p.events > 1 ? "s" : ""} become personal again, owned by ${p.owner_email ?? "the agenda owner"}`,
                );
              return out;
            }}
            onConfirm={async () => {
              if (!toUnshare) return;
              const res = (await unshareFn({
                data: { organizationId: id, agendaId: toUnshare.id },
              })) as { ok?: boolean };
              if (!res?.ok) toast.error("Could not unshare that agenda.");
              else toast.success("Agenda moved back to personal");
              qc.invalidateQueries({ queryKey: ["agendas"] });
              refresh();
            }}
          />
        </TabsContent>

        <TabsContent value="analytics" className="pt-4">
          <AnalyticsPanel organizationId={id} />
        </TabsContent>

        <TabsContent value="activity" className="pt-4">
          <ActivityPanel organizationId={id} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
