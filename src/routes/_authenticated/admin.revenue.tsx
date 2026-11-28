import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { CreditCard, Euro, TrendingUp } from "lucide-react";
import { adminRevenueAnalytics } from "@/lib/admin.functions";
import { AdminPageHeader, DataState, KpiCard, money, num } from "@/components/admin/admin-ui";

export const Route = createFileRoute("/_authenticated/admin/revenue")({
  ssr: false,
  component: AdminRevenuePage,
});

interface Analytics {
  revenue_series: Array<{ month: string; revenue_cents: number; failed: number; new_subs: number; cancellations: number }>;
  revenue_by_plan: Array<{ plan: string; cents: number }>;
  revenue_by_cycle: Array<{ cycle: string; cents: number }>;
  subs_by_plan: Array<{ plan: string; count: number }>;
  total_revenue_cents: number; month_revenue_cents: number; year_revenue_cents: number;
  failed_payments: number; transactions_count: number;
}

const COLORS = ["var(--primary)", "var(--info)", "var(--success)", "var(--warning)"];

function AdminRevenuePage() {
  const fetchAnalytics = useServerFn(adminRevenueAnalytics);
  const [months, setMonths] = useState(12);

  const q = useQuery({
    queryKey: ["admin", "revenue", months],
    queryFn: async () => {
      const res = await fetchAnalytics({ data: { months } });
      if (!res.ok) throw new Error(res.code === "FORBIDDEN" ? "Access denied." : "Revenue analytics are unavailable.");
      return res.data as unknown as Analytics;
    },
  });

  const d = q.data;
  const series = (d?.revenue_series ?? []).map((r) => ({ ...r, revenue: r.revenue_cents / 100 }));
  const hasRevenue = (d?.total_revenue_cents ?? 0) > 0;
  const mrr = d?.month_revenue_cents ?? 0;

  return (
    <div>
      <AdminPageHeader
        title="Revenue & Analytics"
        description="Aggregated from the billing transactions and subscription events already stored in the platform."
        actions={
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            value={months}
            onChange={(e) => setMonths(Number(e.target.value))}
            aria-label="Time range"
          >
            <option value={6}>Last 6 months</option>
            <option value={12}>Last 12 months</option>
            <option value={24}>Last 24 months</option>
          </select>
        }
      />

      <DataState loading={q.isLoading} error={q.error} empty={!d} emptyLabel="No revenue data available." onRetry={() => q.refetch()}>
        {d ? (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard label="MRR" value={money(mrr)} icon={Euro} tone="success" hint="Payments received this month" />
              <KpiCard label="ARR" value={hasRevenue ? money(mrr * 12) : "Unavailable"} icon={TrendingUp}
                hint={hasRevenue ? "MRR × 12 (approximation)" : "Not enough payment history"} />
              <KpiCard label="Revenue this year" value={money(d.year_revenue_cents)} icon={Euro} />
              <KpiCard label="Total revenue" value={money(d.total_revenue_cents)} icon={Euro} />
              <KpiCard label="Successful payments" value={num(d.transactions_count)} icon={CreditCard} />
              <KpiCard label="Failed payments" value={num(d.failed_payments)} icon={CreditCard} tone="destructive" />
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              <ChartCard title="Revenue over time">
                {hasRevenue ? (
                  <ResponsiveContainer width="100%" height={260}>
                    <AreaChart data={series}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v: number) => `€${v.toFixed(2)}`} />
                      <Area type="monotone" dataKey="revenue" stroke="var(--primary)" fill="var(--primary)" fillOpacity={0.18} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : <Unavailable />}
              </ChartCard>

              <ChartCard title="New subscriptions vs cancellations">
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={series}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="new_subs" name="New" fill="var(--success)" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="cancellations" name="Cancellations" fill="var(--destructive)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>

              <ChartCard title="Active subscriptions by plan">
                {(d.subs_by_plan ?? []).length ? (
                  <ResponsiveContainer width="100%" height={260}>
                    <PieChart>
                      <Pie data={d.subs_by_plan} dataKey="count" nameKey="plan" outerRadius={90} label>
                        {d.subs_by_plan.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                ) : <Unavailable label="No active subscriptions yet." />}
              </ChartCard>

              <ChartCard title="Revenue by plan and billing cycle">
                {hasRevenue ? (
                  <div className="space-y-4 py-2">
                    <Breakdown title="By plan" rows={d.revenue_by_plan.map((r) => ({ label: r.plan, cents: r.cents }))} />
                    <Breakdown title="By billing cycle" rows={d.revenue_by_cycle.map((r) => ({ label: r.cycle, cents: r.cents }))} />
                  </div>
                ) : <Unavailable />}
              </ChartCard>
            </div>
          </div>
        ) : null}
      </DataState>
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Unavailable({ label = "Metric unavailable — no payment history recorded yet." }: { label?: string }) {
  return <p className="py-20 text-center text-sm text-muted-foreground">{label}</p>;
}

function Breakdown({ title, rows }: { title: string; rows: Array<{ label: string; cents: number }> }) {
  const total = rows.reduce((a, r) => a + r.cents, 0) || 1;
  return (
    <div>
      <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">{title}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No data.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.label}>
              <div className="flex justify-between text-sm">
                <span className="capitalize">{r.label}</span>
                <span className="tabular-nums">{money(r.cents)}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary" style={{ width: `${(r.cents / total) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
