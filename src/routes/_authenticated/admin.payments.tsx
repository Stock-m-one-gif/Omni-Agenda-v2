import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Search } from "lucide-react";
import { adminListPayments } from "@/lib/admin.functions";
import {
  AdminPageHeader, DataState, Pager, PlanPill, StatusPill, TableShell, dateTime, money, tdCls, thCls,
} from "@/components/admin/admin-ui";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/_authenticated/admin/payments")({
  ssr: false,
  component: AdminPaymentsPage,
});

interface Row {
  id: string; user_id: string; email: string; display_name: string | null;
  amount_cents: number; currency: string; status: string; plan: string | null;
  billing_cycle: string | null; provider: string; description: string | null;
  invoice_url: string | null; provider_invoice_id: string | null;
  failure_reason: string | null; occurred_at: string;
}

const LIMIT = 25;
const selectCls = "h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground";

function AdminPaymentsPage() {
  const list = useServerFn(adminListPayments);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [plan, setPlan] = useState("");
  const [provider, setProvider] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);

  const q = useQuery({
    queryKey: ["admin", "payments", search, status, plan, provider, from, to, offset],
    queryFn: async () => {
      const res = await list({ data: { search, status, plan, provider, from, to, limit: LIMIT, offset } });
      if (!res.ok) throw new Error(res.code === "FORBIDDEN" ? "Access denied." : "Payments could not be loaded.");
      return res.data as unknown as { rows: Row[]; total: number; succeeded_cents: number };
    },
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];
  const reset = () => setOffset(0);

  return (
    <div>
      <AdminPageHeader
        title="Payments"
        description="Billing transactions recorded by the payment provider webhook."
        actions={
          <span className="rounded-lg border border-border bg-card px-3 py-1.5 text-sm">
            Successful in filter: <strong className="tabular-nums">{money(q.data?.succeeded_cents ?? 0)}</strong>
          </span>
        }
      />

      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search email or description…" value={search}
            onChange={(e) => { setSearch(e.target.value); reset(); }} />
        </div>
        <select className={selectCls} value={status} onChange={(e) => { setStatus(e.target.value); reset(); }} aria-label="Filter by payment status">
          <option value="">All statuses</option>
          {["succeeded", "failed", "pending", "refunded"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className={selectCls} value={plan} onChange={(e) => { setPlan(e.target.value); reset(); }} aria-label="Filter by plan">
          <option value="">All plans</option>
          <option value="pro">Pro</option>
          <option value="business">Business</option>
        </select>
        <select className={selectCls} value={provider} onChange={(e) => { setProvider(e.target.value); reset(); }} aria-label="Filter by provider">
          <option value="">All providers</option>
          <option value="stripe">Stripe</option>
          <option value="paddle">Paddle</option>
          <option value="trial">Trial</option>
        </select>
        <input type="date" className={selectCls} value={from} onChange={(e) => { setFrom(e.target.value); reset(); }} aria-label="From date" />
        <input type="date" className={selectCls} value={to} onChange={(e) => { setTo(e.target.value); reset(); }} aria-label="To date" />
      </div>

      <div className="rounded-xl border border-border bg-card">
        <DataState loading={q.isLoading} error={q.error} empty={rows.length === 0}
          emptyLabel="No transactions available." onRetry={() => q.refetch()}>
          <TableShell>
            <thead className="border-b border-border">
              <tr>
                <th className={thCls}>Date</th>
                <th className={thCls}>Customer</th>
                <th className={thCls}>Amount</th>
                <th className={thCls}>Status</th>
                <th className={thCls}>Plan / cycle</th>
                <th className={thCls}>Provider</th>
                <th className={thCls}>Reference</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
                  <td className={`${tdCls} text-muted-foreground`}>{dateTime(r.occurred_at)}</td>
                  <td className={tdCls}>
                    <Link to="/admin/users/$userId" params={{ userId: r.user_id }} className="hover:text-primary">
                      {r.display_name || r.email}
                    </Link>
                  </td>
                  <td className={`${tdCls} font-medium tabular-nums`}>{money(r.amount_cents, r.currency)}</td>
                  <td className={tdCls}><StatusPill value={r.status} /></td>
                  <td className={tdCls}>
                    {r.plan ? <PlanPill plan={r.plan} /> : "—"}
                    <span className="ml-1 text-xs text-muted-foreground">{r.billing_cycle ?? ""}</span>
                  </td>
                  <td className={`${tdCls} text-muted-foreground`}>{r.provider}</td>
                  <td className={tdCls}>
                    {r.invoice_url ? (
                      <a className="text-primary hover:underline" href={r.invoice_url} target="_blank" rel="noreferrer">Invoice</a>
                    ) : (
                      <span className="text-xs text-muted-foreground">{r.provider_invoice_id ?? r.failure_reason ?? "—"}</span>
                    )}
                  </td>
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
