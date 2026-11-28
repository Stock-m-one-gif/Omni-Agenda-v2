import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Activity, Loader2 } from "lucide-react";
import { activityFeed, activityFilters } from "@/lib/organizations.functions";
import { Button } from "@/components/ui/button";

type Row = {
  id: string;
  action: string;
  target_type: string | null;
  metadata: Record<string, string | number | boolean | null> | null;
  created_at: string;
  actor_name: string;
};

/** Rend le metadata lisible sans inventer de vocabulaire par action. */
const details = (r: Row): string => {
  const m = r.metadata;
  if (!m) return "";
  const parts: string[] = [];
  // Les clés qui identifient la cible passent en premier.
  for (const k of ["email", "name", "title", "to_email", "from_email"]) {
    if (m[k]) parts.push(String(m[k]));
  }
  // Puis les conséquences chiffrées, telles qu'elles ont été journalisées.
  for (const [k, v] of Object.entries(m)) {
    if (typeof v === "number" && v > 0) parts.push(`${v} ${k.replace(/_/g, " ")}`);
  }
  return parts.join(" · ");
};

/**
 * Journal d'activité.
 *
 * La table stocke actor_id, target_type, target_id et metadata. L'écran
 * précédent affichait `action` et `created_at` — « member removed · 14:32 ».
 * Qui a retiré qui, et avec quelles conséquences, était perdu alors que tout
 * était en base.
 *
 * C'est une question de conformité : toute entreprise qui achète un SaaS
 * d'équipe demande un journal d'audit. Il n'avait par ailleurs ni filtre ni
 * pagination — `.limit(50)` en dur, au-delà l'historique était inaccessible.
 */
export function ActivityPanel({ organizationId }: { organizationId: string }) {
  const feedFn = useServerFn(activityFeed);
  const filtersFn = useServerFn(activityFilters);

  const [actor, setActor] = useState<string>("");
  const [action, setAction] = useState<string>("");
  // Pile de curseurs : chaque entrée est le point d'entrée d'une page.
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const page = cursors.length - 1;

  const filters = useQuery({
    queryKey: ["org", organizationId, "activity-filters"],
    queryFn: () => filtersFn({ data: { organizationId } }),
  });

  const feed = useQuery({
    queryKey: ["org", organizationId, "activity", actor, action, cursors[page]],
    queryFn: () =>
      feedFn({
        data: {
          organizationId,
          ...(actor ? { actor } : {}),
          ...(action ? { action } : {}),
          ...(cursors[page] ? { before: cursors[page] as string } : {}),
          limit: 25,
        },
      }),
  });

  const rows = (feed.data?.rows ?? []) as Row[];
  const nextBefore = feed.data?.next_before ?? null;
  // 25 lignes pleines = il reste probablement une page.
  const hasMore = rows.length === 25 && !!nextBefore;

  const resetTo = (fn: () => void) => {
    fn();
    setCursors([null]);
  };

  const opts = filters.data ?? {
    actions: [] as string[],
    actors: [] as { id: string; name: string }[],
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Filter by person"
          value={actor}
          onChange={(e) => resetTo(() => setActor(e.target.value))}
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="">Everyone</option>
          {opts.actors.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by action"
          value={action}
          onChange={(e) => resetTo(() => setAction(e.target.value))}
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="">All actions</option>
          {opts.actions.map((a) => (
            <option key={a} value={a}>
              {a.replace(/_/g, " ")}
            </option>
          ))}
        </select>

        {(actor || action) && (
          <Button
            size="sm"
            variant="ghost"
            className="text-xs"
            onClick={() =>
              resetTo(() => {
                setActor("");
                setAction("");
              })
            }
          >
            Clear filters
          </Button>
        )}
      </div>

      {feed.isLoading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading activity…
        </p>
      ) : !rows.length ? (
        <div className="rounded-xl border border-dashed border-border p-6 text-center">
          <Activity className="mx-auto size-7 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">
            {actor || action ? "Nothing matches these filters" : "No activity yet"}
          </p>
        </div>
      ) : (
        <ol className="space-y-2">
          {rows.map((r) => {
            const d = details(r);
            return (
              <li key={r.id} className="rounded-xl border border-border px-4 py-3 text-sm">
                <p className="font-medium">
                  {/* Qui, quoi, à qui — les trois manquaient. */}
                  <span>{r.actor_name}</span>{" "}
                  <span className="font-normal text-muted-foreground">
                    {r.action.replace(/_/g, " ")}
                  </span>
                </p>
                {d && <p className="mt-0.5 text-xs">{d}</p>}
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {new Date(r.created_at).toLocaleString()}
                  {r.target_type ? ` · ${r.target_type}` : ""}
                </p>
              </li>
            );
          })}
        </ol>
      )}

      {(page > 0 || hasMore) && (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={page === 0}
            onClick={() => setCursors((c) => c.slice(0, -1))}
          >
            Previous
          </Button>
          <span className="text-xs text-muted-foreground">Page {page + 1}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={!hasMore}
            onClick={() => setCursors((c) => [...c, nextBefore])}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
