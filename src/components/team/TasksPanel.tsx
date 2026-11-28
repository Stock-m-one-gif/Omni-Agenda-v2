import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  assignTask,
  createTeamTask,
  listAssignableTasks,
  listMembers,
  listSharedAgendas,
  setTaskStatus,
} from "@/lib/organizations.functions";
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
import { Badge } from "@/components/ui/badge";
import { AlertCircle, CheckCircle2, Circle, Clock, Loader2, Plus, UserPlus } from "lucide-react";

type Task = {
  id: string;
  title: string;
  description: string | null;
  date: string;
  time: string | null;
  status: string;
  priority: string;
  assigned_to: string | null;
  assignee_name: string | null;
  is_overdue: boolean;
};

type Member = {
  id: string;
  user_id: string | null;
  email: string | null;
  display_name: string | null;
  status: string;
};

const STATUS_ORDER = ["pending", "in_progress", "completed"] as const;
const STATUS_LABEL: Record<string, string> = {
  pending: "To do",
  in_progress: "In progress",
  completed: "Done",
};

/**
 * Assignation de tâches.
 *
 * Le backend existait depuis le premier jour (colonnes assigned_to /
 * assigned_by / assigned_at, RLS, org_team_analytics) et n'avait AUCUNE
 * interface. Conséquence : `assigned_to` valait NULL partout, donc chaque
 * chiffre de l'onglet Analytics valait 0 — pour une fonctionnalité vendue sur
 * la page tarifs.
 *
 * Deux vues dans un seul écran, parce que ce sont deux métiers :
 *   • « My tasks »  — ce qu'on m'a confié. C'est la seule vue à laquelle un
 *     membre simple a droit, et le seul écran qu'il ouvrira tous les jours.
 *   • « Everyone »  — la répartition. Réservée aux managers et au-dessus :
 *     c'est la vue qui sert à distribuer, pas à travailler.
 */
export function TasksPanel({
  organizationId,
  canAssign,
}: {
  organizationId: string;
  canAssign: boolean;
}) {
  const listFn = useServerFn(listAssignableTasks);
  const membersFn = useServerFn(listMembers);
  const agendasFn = useServerFn(listSharedAgendas);
  const assignFn = useServerFn(assignTask);
  const statusFn = useServerFn(setTaskStatus);
  const createFn = useServerFn(createTeamTask);
  const qc = useQueryClient();

  // Un manager arrive sur la répartition, un membre sur ses propres tâches.
  const [scope, setScope] = useState<"mine" | "all">(canAssign ? "all" : "mine");
  const [filter, setFilter] = useState<string>("open");
  const [createOpen, setCreateOpen] = useState(false);

  const tasks = useQuery({
    queryKey: ["org", organizationId, "tasks", scope, filter],
    queryFn: () =>
      listFn({
        data: {
          organizationId,
          mine: scope === "mine",
          ...(filter === "open"
            ? {}
            : { status: filter as "pending" | "in_progress" | "completed" }),
        },
      }),
  });

  const members = useQuery({
    queryKey: ["org", organizationId, "members"],
    queryFn: () => membersFn({ data: { organizationId } }),
  });

  const agendas = useQuery({
    queryKey: ["org", organizationId, "agendas"],
    queryFn: () => agendasFn({ data: { organizationId } }),
    enabled: canAssign,
  });

  const rows = useMemo(() => {
    const all = ((tasks.data as { tasks?: Task[] } | undefined)?.tasks ?? []) as Task[];
    // « open » n'est pas un statut en base : c'est « tout sauf terminé ».
    return filter === "open" ? all.filter((t) => t.status !== "completed") : all;
  }, [tasks.data, filter]);

  const memberRows = (
    ((members.data as { members?: Member[] } | undefined)?.members ?? []) as Member[]
  ).filter((m) => m.user_id && m.status === "active");

  const agendaRows =
    (agendas.data as { agendas?: { id: string; name: string }[] } | undefined)?.agendas ?? [];

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["org", organizationId, "tasks"] });
    // Les analytics sont dérivées des assignations : les rafraîchir aussi,
    // sinon l'écran affiche des chiffres périmés juste à côté.
    qc.invalidateQueries({ queryKey: ["org", organizationId, "analytics"] });
    qc.invalidateQueries({ queryKey: ["org", organizationId, "activity"] });
  };

  const assignMutation = useMutation({
    mutationFn: (v: { taskId: string; assignedTo: string | null }) =>
      assignFn({ data: { organizationId, taskId: v.taskId, assignedTo: v.assignedTo } }),
    onSuccess: (res: { ok?: boolean; error?: string } | undefined) => {
      if (!res?.ok) {
        const why: Record<string, string> = {
          NOT_AUTHORIZED: "You need the manager role to assign tasks.",
          NOT_A_MEMBER: "That person is not a member of this organization.",
          NOT_FOUND: "That task no longer exists.",
          NOT_AN_ORG_TASK: "This task does not belong to the organization.",
        };
        toast.error(why[res?.error ?? ""] ?? "Could not assign that task.");
      }
      refresh();
    },
  });

  const statusMutation = useMutation({
    mutationFn: (v: { taskId: string; status: "pending" | "in_progress" | "completed" }) =>
      statusFn({ data: { organizationId, taskId: v.taskId, status: v.status } }),
    onSuccess: (res: { ok?: boolean; error?: string } | undefined) => {
      if (!res?.ok) toast.error("Could not update that task.");
      refresh();
    },
  });

  const nameOf = (t: Task) =>
    t.assignee_name ??
    memberRows.find((m) => m.user_id === t.assigned_to)?.display_name ??
    memberRows.find((m) => m.user_id === t.assigned_to)?.email ??
    "Unassigned";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border border-input p-0.5">
          <button
            type="button"
            onClick={() => setScope("mine")}
            className={`rounded px-3 py-1 text-xs ${scope === "mine" ? "bg-primary text-primary-foreground" : ""}`}
          >
            My tasks
          </button>
          {canAssign && (
            <button
              type="button"
              onClick={() => setScope("all")}
              className={`rounded px-3 py-1 text-xs ${scope === "all" ? "bg-primary text-primary-foreground" : ""}`}
            >
              Everyone
            </button>
          )}
        </div>

        <select
          aria-label="Filter by status"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="open">Open</option>
          {STATUS_ORDER.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>

        {canAssign && (
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button size="sm" className="ml-auto gap-1.5">
                <Plus className="size-4" /> New task
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>New team task</DialogTitle>
              </DialogHeader>
              {agendaRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Create a shared agenda first — a team task has to live in one.
                </p>
              ) : (
                <form
                  className="space-y-3"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    const assigned = String(f.get("assignedTo") ?? "");
                    const res = (await createFn({
                      data: {
                        organizationId,
                        agendaId: String(f.get("agendaId")),
                        title: String(f.get("title")),
                        date: String(f.get("date")),
                        priority: String(f.get("priority") ?? "medium") as
                          "low" | "medium" | "high",
                        ...(assigned ? { assignedTo: assigned } : {}),
                      },
                    })) as { ok?: boolean; error?: string };
                    if (!res?.ok) toast.error("Could not create that task.");
                    else {
                      toast.success("Task created");
                      setCreateOpen(false);
                    }
                    refresh();
                  }}
                >
                  <div className="grid gap-2">
                    <Label htmlFor="title">Title</Label>
                    <Input id="title" name="title" required maxLength={120} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="agendaId">Shared agenda</Label>
                    <select
                      id="agendaId"
                      name="agendaId"
                      required
                      className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                    >
                      {agendaRows.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="grid gap-2">
                      <Label htmlFor="date">Due date</Label>
                      <Input
                        id="date"
                        name="date"
                        type="date"
                        required
                        defaultValue={new Date().toISOString().slice(0, 10)}
                      />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="priority">Priority</Label>
                      <select
                        id="priority"
                        name="priority"
                        defaultValue="medium"
                        className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="assignedTo">Assign to</Label>
                    <select
                      id="assignedTo"
                      name="assignedTo"
                      defaultValue=""
                      className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                    >
                      <option value="">Nobody yet</option>
                      {memberRows.map((m) => (
                        <option key={m.id} value={m.user_id ?? ""}>
                          {m.display_name ?? m.email}
                        </option>
                      ))}
                    </select>
                  </div>
                  <DialogFooter>
                    <Button type="submit">Create task</Button>
                  </DialogFooter>
                </form>
              )}
            </DialogContent>
          </Dialog>
        )}
      </div>

      {tasks.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading tasks…
        </div>
      ) : rows.length === 0 ? (
        // Un état vide qui explique, plutôt qu'un « 0 » muet.
        <div className="rounded-xl border border-dashed border-border p-6 text-center">
          <UserPlus className="mx-auto size-7 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">
            {scope === "mine" ? "Nothing assigned to you" : "No tasks yet"}
          </p>
          <p className="mx-auto mt-1 max-w-sm text-xs text-muted-foreground">
            {scope === "mine"
              ? "Tasks a manager assigns to you show up here."
              : canAssign
                ? "Create a task and assign it to someone. Team analytics are built from these assignments — until tasks are assigned, every figure stays at zero."
                : "No tasks have been created yet."}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border">
          <table className="w-full text-sm">
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className="border-b border-border/60 last:border-0">
                  <td className="px-3 py-3">
                    <button
                      type="button"
                      aria-label={t.status === "completed" ? "Mark as to do" : "Mark as done"}
                      onClick={() =>
                        statusMutation.mutate({
                          taskId: t.id,
                          status: t.status === "completed" ? "pending" : "completed",
                        })
                      }
                      className="text-muted-foreground hover:text-foreground"
                    >
                      {t.status === "completed" ? (
                        <CheckCircle2 className="size-5 text-primary" />
                      ) : t.status === "in_progress" ? (
                        <Clock className="size-5" />
                      ) : (
                        <Circle className="size-5" />
                      )}
                    </button>
                  </td>
                  <td className="py-3 pr-3">
                    <p
                      className={`font-medium ${t.status === "completed" ? "text-muted-foreground line-through" : ""}`}
                    >
                      {t.title}
                    </p>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      {t.is_overdue && (
                        <span className="inline-flex items-center gap-1 text-destructive">
                          <AlertCircle className="size-3" /> Overdue
                        </span>
                      )}
                      {t.date}
                      {t.priority === "high" && (
                        <Badge variant="outline" className="h-4 px-1 text-[10px]">
                          High
                        </Badge>
                      )}
                    </p>
                  </td>
                  <td className="px-3 py-3 text-right">
                    {canAssign ? (
                      <select
                        aria-label={`Assignee for ${t.title}`}
                        value={t.assigned_to ?? ""}
                        onChange={(e) =>
                          assignMutation.mutate({
                            taskId: t.id,
                            assignedTo: e.target.value === "" ? null : e.target.value,
                          })
                        }
                        className="h-8 max-w-[11rem] rounded-md border border-input bg-background px-2 text-xs"
                      >
                        <option value="">Unassigned</option>
                        {memberRows.map((m) => (
                          <option key={m.id} value={m.user_id ?? ""}>
                            {m.display_name ?? m.email}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs text-muted-foreground">{nameOf(t)}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Le lien de cause à effet, dit une fois, là où il compte. */}
      {canAssign && rows.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Team analytics are computed from these assignments.
        </p>
      )}
    </div>
  );
}
