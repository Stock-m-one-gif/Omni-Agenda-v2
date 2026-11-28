import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Search, ShieldCheck } from "lucide-react";
import { adminListUsers } from "@/lib/admin.functions";
import {
  AdminPageHeader, DataState, Pager, PlanPill, StatusPill, TableShell, dateTime, tdCls, thCls,
} from "@/components/admin/admin-ui";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/_authenticated/admin/users/")({
  ssr: false,
  component: AdminUsersPage,
});

interface Row {
  id: string; display_name: string | null; email: string; created_at: string;
  last_sign_in_at: string | null; last_activity: string | null;
  plan: string; status: string; is_admin: boolean;
}

const LIMIT = 25;

const selectCls =
  "h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground";

function AdminUsersPage() {
  const list = useServerFn(adminListUsers);
  const [search, setSearch] = useState("");
  const [plan, setPlan] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("created_desc");
  const [offset, setOffset] = useState(0);

  const q = useQuery({
    queryKey: ["admin", "users", search, plan, status, sort, offset],
    queryFn: async () => {
      const res = await list({ data: { search, plan, status, sort, limit: LIMIT, offset } });
      if (!res.ok) throw new Error(res.code === "FORBIDDEN" ? "Access denied." : "Users could not be loaded.");
      return res.data as unknown as { rows: Row[]; total: number };
    },
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];

  return (
    <div>
      <AdminPageHeader title="Users" description="Every registered Omni Agenda account, paginated on the server." />

      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Search name or email…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setOffset(0); }}
          />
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
        <select className={selectCls} value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort users">
          <option value="created_desc">Newest first</option>
          <option value="created_asc">Oldest first</option>
          <option value="email_asc">Email A–Z</option>
          <option value="activity_desc">Recent activity</option>
        </select>
      </div>

      <div className="rounded-xl border border-border bg-card">
        <DataState
          loading={q.isLoading}
          error={q.error}
          empty={rows.length === 0}
          emptyLabel="No users found."
          onRetry={() => q.refetch()}
        >
          <TableShell>
            <thead className="border-b border-border">
              <tr>
                <th className={thCls}>User</th>
                <th className={thCls}>Registered</th>
                <th className={thCls}>Last activity</th>
                <th className={thCls}>Plan</th>
                <th className={thCls}>Status</th>
                <th className={thCls}>Account</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
                  <td className={tdCls}>
                    <Link to="/admin/users/$userId" params={{ userId: r.id }} className="block">
                      <span className="font-medium text-foreground hover:text-primary">{r.display_name || "—"}</span>
                      <span className="block text-xs text-muted-foreground">{r.email}</span>
                    </Link>
                  </td>
                  <td className={`${tdCls} text-muted-foreground`}>{dateTime(r.created_at)}</td>
                  <td className={`${tdCls} text-muted-foreground`}>{dateTime(r.last_activity ?? r.last_sign_in_at)}</td>
                  <td className={tdCls}><PlanPill plan={r.plan} /></td>
                  <td className={tdCls}><StatusPill value={r.status} /></td>
                  <td className={tdCls}>
                    {r.is_admin ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                        <ShieldCheck className="size-3.5" /> Admin
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">Standard</span>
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
