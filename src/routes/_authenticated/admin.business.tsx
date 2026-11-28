import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Search } from "lucide-react";
import { adminListBusinessAccounts } from "@/lib/admin.functions";
import {
  AdminPageHeader, DataState, Pager, StatusPill, TableShell, date, num, tdCls, thCls,
} from "@/components/admin/admin-ui";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/_authenticated/admin/business")({
  ssr: false,
  component: AdminBusinessPage,
});

interface Row {
  id: string; user_id: string; email: string; display_name: string | null;
  status: string; seats: number; billing_cycle: string | null; provider: string | null;
  started_at: string | null; current_period_end: string | null;
  cancel_at_period_end: boolean; created_at: string; agendas: number;
}

const LIMIT = 25;

function AdminBusinessPage() {
  const list = useServerFn(adminListBusinessAccounts);
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);

  const q = useQuery({
    queryKey: ["admin", "business", search, offset],
    queryFn: async () => {
      const res = await list({ data: { search, limit: LIMIT, offset } });
      if (!res.ok) throw new Error(res.code === "FORBIDDEN" ? "Access denied." : "Business accounts could not be loaded.");
      return res.data as unknown as { rows: Row[]; total: number };
    },
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];

  return (
    <div>
      <AdminPageHeader
        title="Business Accounts"
        description="Business-plan customers across the platform. Team membership tables do not exist yet, so seats reflect the subscription record."
      />

      <div className="mb-3 relative max-w-sm">
        <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-8" placeholder="Search owner…" value={search}
          onChange={(e) => { setSearch(e.target.value); setOffset(0); }} />
      </div>

      <div className="rounded-xl border border-border bg-card">
        <DataState loading={q.isLoading} error={q.error} empty={rows.length === 0}
          emptyLabel="No Business accounts yet." onRetry={() => q.refetch()}>
          <TableShell>
            <thead className="border-b border-border">
              <tr>
                <th className={thCls}>Account owner</th>
                <th className={thCls}>Seats</th>
                <th className={thCls}>Agendas</th>
                <th className={thCls}>Status</th>
                <th className={thCls}>Cycle</th>
                <th className={thCls}>Created</th>
                <th className={thCls}>Renews</th>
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
                  <td className={`${tdCls} tabular-nums`}>{num(r.seats)}</td>
                  <td className={`${tdCls} tabular-nums`}>{num(r.agendas)}</td>
                  <td className={tdCls}><StatusPill value={r.status} /></td>
                  <td className={`${tdCls} text-muted-foreground`}>{r.billing_cycle ?? "—"}</td>
                  <td className={`${tdCls} text-muted-foreground`}>{date(r.created_at)}</td>
                  <td className={`${tdCls} text-muted-foreground`}>{date(r.current_period_end)}</td>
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
