import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, Lock, ShieldCheck } from "lucide-react";
import { billingStatus } from "@/lib/billing.functions";
import { adminSystemActivity } from "@/lib/admin.functions";
import { AdminPageHeader, DataState, dateTime } from "@/components/admin/admin-ui";

export const Route = createFileRoute("/_authenticated/admin/settings")({
  ssr: false,
  component: AdminSettingsPage,
});

interface AuditRow { id: string; event: string; email: string | null; detail: string | null; created_at: string }

function AdminSettingsPage() {
  const status = useServerFn(billingStatus);
  const fetchActivity = useServerFn(adminSystemActivity);

  const billing = useQuery({ queryKey: ["admin", "billing-status"], queryFn: () => status(), staleTime: 300_000 });
  const audit = useQuery({
    queryKey: ["admin", "audit"],
    queryFn: async () => {
      const res = await fetchActivity({ data: { source: "admin", limit: 25, offset: 0 } });
      if (!res.ok) throw new Error("Audit log could not be loaded.");
      return res.data as unknown as { rows: AuditRow[]; total: number };
    },
  });

  return (
    <div>
      <AdminPageHeader title="Admin Settings" description="Platform configuration and the administrator audit trail." />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><KeyRound className="size-4 text-primary" /> Payment provider</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Provider</dt>
              <dd className="capitalize">{billing.data?.provider ?? "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Live checkout</dt>
              <dd>{billing.data?.configured ? "Configured" : "Not configured"}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">
            The provider webhook remains the single source of truth for payments and subscription status. Administrators
            cannot create, confirm or alter payments from this console.
          </p>
        </section>

        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="size-4 text-primary" /> Access control</h2>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li>Admin access is granted only through the <code className="rounded bg-muted px-1">user_roles</code> table.</li>
            <li>Roles cannot be created or changed from any client-side surface.</li>
            <li>Every admin query is authorized inside the database before any row is returned.</li>
            <li>Free, Pro and Business plans grant no administrative privileges.</li>
          </ul>
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-border bg-muted/50 p-3 text-xs text-muted-foreground">
            <Lock className="mt-0.5 size-3.5 shrink-0" />
            Destructive administrative actions are intentionally not implemented. When added, they will require server-side
            authorization, explicit confirmation and an audit entry.
          </div>
        </section>
      </div>

      <section className="mt-4 rounded-xl border border-border bg-card">
        <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">Recent admin activity</h2>
        <DataState loading={audit.isLoading} error={audit.error} empty={(audit.data?.rows.length ?? 0) === 0}
          emptyLabel="No admin actions recorded yet." onRetry={() => audit.refetch()}>
          <ul className="divide-y divide-border/60">
            {(audit.data?.rows ?? []).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span className="font-medium capitalize">{r.event.replace(/_/g, " ")}</span>
                <span className="text-xs text-muted-foreground">{r.email ?? "—"} · {dateTime(r.created_at)}</span>
              </li>
            ))}
          </ul>
        </DataState>
      </section>
    </div>
  );
}
