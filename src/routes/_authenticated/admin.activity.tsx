import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { adminSystemActivity } from "@/lib/admin.functions";
import {
  AdminPageHeader, DataState, Pager, StatusPill, TableShell, dateTime, tdCls, thCls,
} from "@/components/admin/admin-ui";

export const Route = createFileRoute("/_authenticated/admin/activity")({
  ssr: false,
  component: AdminActivityPage,
});

interface Row {
  id: string; source: string; event: string; user_id: string | null;
  email: string | null; status: string; detail: string | null; created_at: string;
}

const LIMIT = 50;
const SOURCES = [
  { value: "", label: "All sources" },
  { value: "subscription", label: "Subscription events" },
  { value: "payment", label: "Payments" },
  { value: "webhook", label: "Webhooks" },
  { value: "admin", label: "Admin audit" },
];

function AdminActivityPage() {
  const fetchActivity = useServerFn(adminSystemActivity);
  const [source, setSource] = useState("");
  const [offset, setOffset] = useState(0);

  const q = useQuery({
    queryKey: ["admin", "activity", source, offset],
    queryFn: async () => {
      const res = await fetchActivity({ data: { source, limit: LIMIT, offset } });
      if (!res.ok) throw new Error(res.code === "FORBIDDEN" ? "Access denied." : "System activity could not be loaded.");
      return res.data as unknown as { rows: Row[]; total: number };
    },
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];

  return (
    <div>
      <AdminPageHeader
        title="System Activity"
        description="Subscription events, payments, provider webhooks and admin audit entries, merged from the existing tables."
        actions={
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            value={source}
            onChange={(e) => { setSource(e.target.value); setOffset(0); }}
            aria-label="Filter by source"
          >
            {SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        }
      />

      <div className="rounded-xl border border-border bg-card">
        <DataState loading={q.isLoading} error={q.error} empty={rows.length === 0}
          emptyLabel="No system activity recorded yet." onRetry={() => q.refetch()}>
          <TableShell>
            <thead className="border-b border-border">
              <tr>
                <th className={thCls}>Date</th>
                <th className={thCls}>Event</th>
                <th className={thCls}>Source</th>
                <th className={thCls}>User</th>
                <th className={thCls}>Status</th>
                <th className={thCls}>Detail</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.source}-${r.id}`} className="border-b border-border/60 last:border-0 hover:bg-muted/40">
                  <td className={`${tdCls} whitespace-nowrap text-muted-foreground`}>{dateTime(r.created_at)}</td>
                  <td className={`${tdCls} font-medium capitalize`}>{r.event?.replace(/_/g, " ")}</td>
                  <td className={`${tdCls} capitalize text-muted-foreground`}>{r.source}</td>
                  <td className={`${tdCls} text-muted-foreground`}>{r.email ?? "—"}</td>
                  <td className={tdCls}><StatusPill value={r.status} /></td>
                  <td className={`${tdCls} text-muted-foreground`}>{r.detail || "—"}</td>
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
