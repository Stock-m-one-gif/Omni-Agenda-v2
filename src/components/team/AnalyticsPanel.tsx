import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Download, Loader2, TrendingUp } from "lucide-react";
import { teamAnalyticsRange } from "@/lib/organizations.functions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const RANGES = [
  { key: "7", label: "7 days" },
  { key: "30", label: "30 days" },
  { key: "90", label: "90 days" },
] as const;

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Analytics d'équipe.
 *
 * L'écran précédent appelait la même RPC puis filtrait
 * `typeof v === "number"` : `per_member` et `activity_series` étant des
 * TABLEAUX, ils étaient calculés à chaque chargement puis jetés. Il ne restait
 * que cinq compteurs globaux, sans plage de dates — « 480 tâches terminées »
 * depuis la création du compte ne dit rien à un gérant.
 */
export function AnalyticsPanel({ organizationId }: { organizationId: string }) {
  const fn = useServerFn(teamAnalyticsRange);
  const [range, setRange] = useState<string>("30");

  const { from, to } = useMemo(() => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - (Number(range) - 1));
    return { from: iso(start), to: iso(end) };
  }, [range]);

  const q = useQuery({
    queryKey: ["org", organizationId, "analytics", from, to],
    queryFn: () => fn({ data: { organizationId, from, to } }),
  });
  const d = q.data;

  const exportCsv = () => {
    if (!d) return;
    const head = ["Member", "Role", "Assigned", "Completed", "Overdue", "Completion %"];
    const body = d.per_member.map((m) => [
      m.display_name ?? "—",
      m.role,
      m.assigned,
      m.completed,
      m.overdue,
      m.completion_rate,
    ]);
    const csv = [head, ...body]
      // Guillemets doublés : un nom contenant une virgule casserait sinon le CSV.
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `team-analytics-${from}_${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (q.isLoading) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading analytics…
      </p>
    );
  }
  if (!d) return <p className="text-sm text-muted-foreground">No team data yet.</p>;

  const tiles = [
    { label: "Tasks", value: d.tasks_total },
    { label: "Completed", value: d.tasks_completed },
    { label: "Pending", value: d.tasks_pending },
    { label: "Overdue", value: d.tasks_overdue },
    { label: "Unassigned", value: d.tasks_unassigned },
    { label: "Members", value: d.members },
  ];

  // Sans assignation, tout reste à zéro : le dire plutôt que d'afficher une
  // grille de zéros que personne ne sait interpréter.
  const empty = d.tasks_total === 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border border-input p-0.5">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={`rounded px-3 py-1 text-xs ${range === r.key ? "bg-primary text-primary-foreground" : ""}`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">
          {from} → {to}
        </span>
        <Button
          size="sm"
          variant="outline"
          className="ml-auto gap-1.5"
          onClick={exportCsv}
          disabled={!d.per_member.length}
        >
          <Download className="size-4" /> Export CSV
        </Button>
      </div>

      {empty ? (
        <div className="rounded-xl border border-dashed border-border p-6 text-center">
          <TrendingUp className="mx-auto size-7 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">No tasks in this period</p>
          <p className="mx-auto mt-1 max-w-sm text-xs text-muted-foreground">
            Create tasks in the Tasks tab and assign them to your team. Every figure here is
            computed from those assignments.
          </p>
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {tiles.map((t) => (
              <div key={t.label} className="rounded-xl border border-border p-4">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">{t.label}</p>
                <p className="mt-1 text-2xl font-semibold">{t.value}</p>
              </div>
            ))}
          </div>

          {/* per_member : le tableau que l'écran jetait. */}
          <div className="overflow-hidden rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                  <th className="px-3 py-2 text-left font-medium">Member</th>
                  <th className="px-3 py-2 text-right font-medium">Assigned</th>
                  <th className="px-3 py-2 text-right font-medium">Done</th>
                  <th className="px-3 py-2 text-right font-medium">Overdue</th>
                  <th className="px-3 py-2 text-right font-medium">Rate</th>
                </tr>
              </thead>
              <tbody>
                {d.per_member.map((m) => (
                  <tr key={m.user_id} className="border-b border-border/60 last:border-0">
                    <td className="px-3 py-2">
                      {m.display_name ?? "—"}
                      <Badge variant="outline" className="ml-2 h-4 px-1 text-[10px]">
                        {m.role}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right">{m.assigned}</td>
                    <td className="px-3 py-2 text-right">{m.completed}</td>
                    <td
                      className={`px-3 py-2 text-right ${m.overdue > 0 ? "text-destructive" : ""}`}
                    >
                      {m.overdue}
                    </td>
                    <td className="px-3 py-2 text-right">{m.completion_rate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* activity_series : l'autre tableau jeté. */}
          <div className="rounded-xl border border-border p-3">
            <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">
              Created vs completed
            </p>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.activity_series}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
                  <XAxis
                    dataKey="day"
                    tick={{ fontSize: 10 }}
                    tickFormatter={(v: string) => v.slice(5)}
                  />
                  <YAxis tick={{ fontSize: 10 }} allowDecimals={false} width={28} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    dataKey="created"
                    name="Created"
                    fill="hsl(var(--primary))"
                    radius={[2, 2, 0, 0]}
                  />
                  <Bar
                    dataKey="completed"
                    name="Completed"
                    fill="hsl(var(--muted-foreground))"
                    radius={[2, 2, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
