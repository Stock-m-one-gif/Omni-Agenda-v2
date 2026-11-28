import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle, Ban, CalendarDays, CreditCard, Euro, Gauge, RefreshCw,
  TrendingUp, UserCheck, Users, XCircle,
} from "lucide-react";
import { adminOverview } from "@/lib/admin.functions";
import { AdminPageHeader, DataState, KpiCard, money, num } from "@/components/admin/admin-ui";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/admin/")({
  ssr: false,
  component: AdminOverviewPage,
});

interface Overview {
  total_users: number; free_users: number; pro_users: number; business_users: number;
  active_subscriptions: number; trialing_subscriptions: number; canceled_subscriptions: number;
  past_due_subscriptions: number; incomplete_subscriptions: number; expired_subscriptions: number;
  failed_payments: number; revenue_cents: number; mrr_cents: number;
  active_users_30d: number; new_users_30d: number; revenue_year_cents: number;
  total_agendas: number; total_events: number;
}

function AdminOverviewPage() {
  const fetchOverview = useServerFn(adminOverview);
  const q = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: async () => {
      const res = await fetchOverview();
      if (!res.ok) throw new Error(res.code === "FORBIDDEN" ? "Access denied." : "Metrics are unavailable right now.");
      return res.data as unknown as Overview;
    },
  });

  const d = q.data;
  const mrr = d?.mrr_cents ?? 0;
  const hasMrr = (d?.revenue_cents ?? 0) > 0;

  return (
    <div>
      <AdminPageHeader
        title="Platform Overview"
        description="Live figures from the Omni Agenda database — no estimates or sample data."
        actions={
          <Button variant="outline" size="sm" onClick={() => q.refetch()}>
            <RefreshCw className="mr-2 size-3.5" /> Refresh
          </Button>
        }
      />

      <DataState loading={q.isLoading} error={q.error} empty={!d} emptyLabel="No metrics available." onRetry={() => q.refetch()}>
        {d ? (
          <div className="space-y-6">
            <section>
              <h2 className="mb-2 text-sm font-medium text-muted-foreground">Users</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <KpiCard label="Total users" value={num(d.total_users)} icon={Users} tone="primary" hint={`${num(d.new_users_30d)} new in 30 days`} />
                <KpiCard label="Active users (30d)" value={num(d.active_users_30d)} icon={UserCheck} tone="success" hint="Users with recorded activity" />
                <KpiCard label="Agendas" value={num(d.total_agendas)} icon={CalendarDays} />
                <KpiCard label="Events" value={num(d.total_events)} icon={CalendarDays} />
              </div>
            </section>

            <section>
              <h2 className="mb-2 text-sm font-medium text-muted-foreground">Plans</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <KpiCard label="Free users" value={num(d.free_users)} icon={Users} />
                <KpiCard label="Pro users" value={num(d.pro_users)} icon={Gauge} tone="primary" />
                <KpiCard label="Business users" value={num(d.business_users)} icon={Gauge} tone="primary" />
              </div>
            </section>

            <section>
              <h2 className="mb-2 text-sm font-medium text-muted-foreground">Subscriptions</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <KpiCard label="Active" value={num(d.active_subscriptions)} icon={Gauge} tone="success" />
                <KpiCard label="Trialing" value={num(d.trialing_subscriptions)} icon={Gauge} />
                <KpiCard label="Past due" value={num(d.past_due_subscriptions)} icon={AlertTriangle} tone="warning" />
                <KpiCard label="Canceled" value={num(d.canceled_subscriptions)} icon={XCircle} />
                <KpiCard label="Expired" value={num(d.expired_subscriptions)} icon={Ban} />
                <KpiCard label="Incomplete" value={num(d.incomplete_subscriptions)} icon={AlertTriangle} />
                <KpiCard label="Failed payments" value={num(d.failed_payments)} icon={CreditCard} tone="destructive" />
              </div>
            </section>

            <section>
              <h2 className="mb-2 text-sm font-medium text-muted-foreground">Revenue</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <KpiCard label="MRR (this month)" value={money(mrr)} icon={Euro} tone="success" hint="Payments received since the 1st" />
                <KpiCard
                  label="ARR"
                  value={hasMrr ? money(mrr * 12) : "Unavailable"}
                  icon={TrendingUp}
                  hint={hasMrr ? "MRR × 12 (approximation)" : "Not enough payment history yet"}
                />
                <KpiCard label="Revenue this year" value={money(d.revenue_year_cents)} icon={Euro} />
                <KpiCard label="Total revenue" value={money(d.revenue_cents)} icon={Euro} />
              </div>
            </section>

            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline"><Link to="/admin/users">Manage users</Link></Button>
              <Button asChild size="sm" variant="outline"><Link to="/admin/payments">View payments</Link></Button>
              <Button asChild size="sm" variant="outline"><Link to="/admin/revenue">Revenue analytics</Link></Button>
            </div>
          </div>
        ) : null}
      </DataState>
    </div>
  );
}
