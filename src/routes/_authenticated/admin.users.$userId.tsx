import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { adminUserDetail } from "@/lib/admin.functions";
import {
  AdminPageHeader, DataState, PlanPill, StatusPill, TableShell, date, dateTime, money, num, tdCls, thCls,
} from "@/components/admin/admin-ui";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/admin/users/$userId")({
  ssr: false,
  component: AdminUserDetailPage,
});

interface Detail {
  profile: {
    id: string; display_name: string | null; email: string; created_at: string;
    last_sign_in_at: string | null; email_confirmed_at: string | null;
    banned_until: string | null; is_admin: boolean; last_activity: string | null;
  } | null;
  subscription: Record<string, unknown> | null;
  transactions: Array<{
    id: string; amount_cents: number; currency: string; status: string; plan: string | null;
    billing_cycle: string | null; provider: string; description: string | null;
    invoice_url: string | null; failure_reason: string | null; occurred_at: string;
  }>;
  history: Array<{ id: string; event_type: string; from_plan: string | null; to_plan: string | null; provider: string | null; created_at: string }>;
  usage: { agendas: number; events: number; events_this_month: number; notifications: number; activity: number };
  agendas: Array<{ id: string; name: string; color: string }>;
  roles: string[];
}

const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="flex items-start justify-between gap-4 border-b border-border/60 py-2 last:border-0">
    <span className="text-xs uppercase tracking-wide text-muted-foreground">{label}</span>
    <span className="text-right text-sm">{value ?? "—"}</span>
  </div>
);

function AdminUserDetailPage() {
  const { userId } = Route.useParams();
  const fetchDetail = useServerFn(adminUserDetail);

  const q = useQuery({
    queryKey: ["admin", "user", userId],
    queryFn: async () => {
      const res = await fetchDetail({ data: { userId } });
      if (!res.ok) throw new Error(res.code === "FORBIDDEN" ? "Access denied." : "This user could not be loaded.");
      return res.data as unknown as Detail;
    },
  });

  const d = q.data;
  const sub = (d?.subscription ?? null) as null | Record<string, string | number | boolean | null>;

  return (
    <div>
      <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
        <Link to="/admin/users"><ArrowLeft className="mr-2 size-4" /> Back to users</Link>
      </Button>

      <DataState loading={q.isLoading} error={q.error} empty={!d?.profile} emptyLabel="User not found." onRetry={() => q.refetch()}>
        {d?.profile ? (
          <>
            <AdminPageHeader
              title={d.profile.display_name || d.profile.email}
              description={d.profile.email}
              actions={
                d.profile.is_admin ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                    <ShieldCheck className="size-3.5" /> Platform admin
                  </span>
                ) : null
              }
            />

            <div className="grid gap-4 lg:grid-cols-3">
              <section className="rounded-xl border border-border bg-card p-4">
                <h2 className="mb-2 text-sm font-semibold">Profile</h2>
                <Row label="Name" value={d.profile.display_name || "—"} />
                <Row label="Email" value={d.profile.email} />
                <Row label="Registered" value={dateTime(d.profile.created_at)} />
                <Row label="Last sign in" value={dateTime(d.profile.last_sign_in_at)} />
                <Row label="Last activity" value={dateTime(d.profile.last_activity)} />
                <Row label="Email confirmed" value={d.profile.email_confirmed_at ? "Yes" : "No"} />
                <Row
                  label="Account status"
                  value={
                    d.profile.banned_until && new Date(d.profile.banned_until) > new Date()
                      ? <StatusPill value="canceled" />
                      : <StatusPill value="active" />
                  }
                />
                <Row label="Roles" value={d.roles.length ? d.roles.join(", ") : "user"} />
              </section>

              <section className="rounded-xl border border-border bg-card p-4">
                <h2 className="mb-2 text-sm font-semibold">Subscription</h2>
                {sub ? (
                  <>
                    <Row label="Plan" value={<PlanPill plan={String(sub.plan)} />} />
                    <Row label="Status" value={<StatusPill value={String(sub.status)} />} />
                    <Row label="Billing cycle" value={(sub.billing_cycle as string) ?? "—"} />
                    <Row label="Started" value={date(sub.started_at as string)} />
                    <Row label="Renews" value={date(sub.current_period_end as string)} />
                    <Row label="Trial ends" value={date(sub.trial_end as string)} />
                    <Row label="Cancels at period end" value={sub.cancel_at_period_end ? "Yes" : "No"} />
                    <Row label="Canceled at" value={date(sub.canceled_at as string)} />
                    <Row label="Provider" value={(sub.provider as string) ?? "—"} />
                    <Row label="Provider subscription" value={(sub.provider_subscription_id as string) ?? "—"} />
                    <Row label="Seats" value={num(sub.seats as number)} />
                  </>
                ) : (
                  <p className="py-6 text-center text-sm text-muted-foreground">No subscription record — Free plan.</p>
                )}
              </section>

              <section className="rounded-xl border border-border bg-card p-4">
                <h2 className="mb-2 text-sm font-semibold">Usage</h2>
                <Row label="Agendas" value={num(d.usage.agendas)} />
                <Row label="Events (total)" value={num(d.usage.events)} />
                <Row label="Events this month" value={num(d.usage.events_this_month)} />
                <Row label="Notifications" value={num(d.usage.notifications)} />
                <Row label="Activity entries" value={num(d.usage.activity)} />
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {d.agendas.map((a) => (
                    <span key={a.id} className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px]">
                      <span className="size-2 rounded-full" style={{ backgroundColor: a.color }} />
                      {a.name}
                    </span>
                  ))}
                </div>
                <p className="mt-4 text-xs text-muted-foreground">
                  Business team membership is not part of the current data model, so no team information is available.
                </p>
              </section>
            </div>

            <section className="mt-4 rounded-xl border border-border bg-card">
              <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">Payment history</h2>
              {d.transactions.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">No transactions available.</p>
              ) : (
                <TableShell>
                  <thead className="border-b border-border">
                    <tr>
                      <th className={thCls}>Date</th>
                      <th className={thCls}>Amount</th>
                      <th className={thCls}>Status</th>
                      <th className={thCls}>Plan</th>
                      <th className={thCls}>Provider</th>
                      <th className={thCls}>Reference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.transactions.map((t) => (
                      <tr key={t.id} className="border-b border-border/60 last:border-0">
                        <td className={`${tdCls} text-muted-foreground`}>{dateTime(t.occurred_at)}</td>
                        <td className={tdCls}>{money(t.amount_cents, t.currency)}</td>
                        <td className={tdCls}><StatusPill value={t.status} /></td>
                        <td className={tdCls}>{t.plan ? <PlanPill plan={t.plan} /> : "—"}</td>
                        <td className={`${tdCls} text-muted-foreground`}>{t.provider}</td>
                        <td className={tdCls}>
                          {t.invoice_url ? (
                            <a className="text-primary hover:underline" href={t.invoice_url} target="_blank" rel="noreferrer">Invoice</a>
                          ) : (
                            <span className="text-muted-foreground">{t.failure_reason ?? "—"}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </TableShell>
              )}
            </section>

            <section className="mt-4 rounded-xl border border-border bg-card">
              <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">Subscription history</h2>
              {d.history.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">No subscription events yet.</p>
              ) : (
                <ul className="divide-y divide-border/60">
                  {d.history.map((h) => (
                    <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                      <span className="font-medium capitalize">{h.event_type.replace(/_/g, " ")}</span>
                      <span className="text-xs text-muted-foreground">
                        {h.from_plan ? `${h.from_plan} → ` : ""}{h.to_plan ?? ""} · {dateTime(h.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <p className="mt-4 text-xs text-muted-foreground">
              This view is read-only. Payment state is owned by the billing provider webhook and cannot be altered from here.
            </p>
          </>
        ) : null}
      </DataState>
    </div>
  );
}
