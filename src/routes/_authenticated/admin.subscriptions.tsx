import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Search } from "lucide-react";
import { adminListSubscriptions } from "@/lib/admin.functions";
import {
  AdminPageHeader, DataState, Pager, PlanPill, StatusPill, TableShell, date, tdCls, thCls,
} from "@/components/admin/admin-ui";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/_authenticated/admin/subscriptions")({
  ssr: false,
  component: AdminSubscriptionsPage,
});

interface Row {
  id: string; user_id: string; email: string; display_name: string | null;
  plan: string; status: string; billing_cycle: string | null; provider: string | null;
  started_at: string | null; current_period_end: string | null;
  cancel_at_period_end: boolean; created_at: string;
}

const LIMIT = 25;
const selectCls = "h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground";

function AdminSubscriptionsPage() {
  const list = useServerFn(adminListSubscriptions);
  const [search, setSearch] = useState("");
  const [plan, setPlan] = useState("");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);

  const q = useQuery({
    queryKey: ["admin", "subscriptions", search, plan, status, offset],
    queryFn: async () => {
      const res = await list({ data: { search, plan, status, limit: LIMIT, offset } });
      if (!res.ok) throw new Error(res.code === "FORBIDDEN" ? "Access denied." : "Subscriptions could not be loaded.");
      return res.data as unknown as { rows: Row[]; total: number };
    },
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];

  return (
    <div>
      <AdminPageHeader title="Subscriptions" description="Read-only view of the platform subscriptions table." />

      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search customer…" value={search}
            onChange={(e) => { setSearch(e.target.value); setOffset(0); }} />
        </div>
        <select className={selectCls} value={plan} onChange={(e) => { setPlan(e.target.value); setOffset(0); }} aria-label="Filter by plan">
          <option value="">All plans</option>
          <option value="free">Free</option>
          <option value="pro">Pro</option>
          <option value="business">Business</option>
        </select>
        <select className={selectCls} value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }} aria-label="Filter by status">
          <option value="">All statuses</option>
          {["active", "trialing", "past_due", "canceled", "expired", "incomplete"].map((s) => (
            <option key={s} value={s}>{s.replace("_", " ")}</option>
          ))}
        </select>
      </div>

      <div className="rounded-xl border border-border bg-card">
        <DataState loading={q.isLoading} error={q.error} empty={rows.length === 0}
          emptyLabel="No subscriptions found." onRetry={() => q.refetch()}>
          <TableShell>
            <thead className="border-b border-border">
              <tr>
                <th className={thCls}>Customer</th>
                <th className={thCls}>Plan</th>
                <th className={thCls}>Status</th>
                <th className={thCls}>Cycle</th>
                <th className={thCls}>Started</th>
                <th className={thCls}>Renews</th>
                <th className={thCls}>Cancellation</th>
                <th className={thCls}>Provider</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
                  <td className={tdCls}>
                    <Link to="/admin/users/$userId" params={{ userId: r.user_id }} className="block">
                      <span className="font-medium hover:text-primary">{r.display_name || "—"}</span>
                      <span className="block text-xs text-muted-foreground">{r.email}</span>
                    </Link>
                  </td>
                  <td className={tdCls}><PlanPill plan={r.plan} /></td>
                  <td className={tdCls}><StatusPill value={r.status} /></td>
                  <td className={`${tdCls} text-muted-foreground`}>{r.billing_cycle ?? "—"}</td>
                  <td className={`${tdCls} text-muted-foreground`}>{date(r.started_at)}</td>
                  <td className={`${tdCls} text-muted-foreground`}>{date(r.current_period_end)}</td>
                  <td className={tdCls}>
                    {r.cancel_at_period_end
                      ? <span className="text-xs font-medium text-warning">Ends at period end</span>
                      : <span className="text-xs text-muted-foreground">—</span>}
                  </td>
                  <td className={`${tdCls} text-muted-foreground`}>{r.provider ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
          <Pager offset={offset} limit={LIMIT} total={q.data?.total ?? 0} onChange={setOffset} />
        </DataState>
      </div>
    </div>
  );
}
