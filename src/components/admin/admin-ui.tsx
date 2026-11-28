/**
 * Shared presentational building blocks for the Admin Dashboard.
 * Uses the existing OmniAgenda design tokens only — no hard-coded colors.
 */
import type { ReactNode } from "react";
import { AlertTriangle, Inbox, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const money = (cents: number | null | undefined, currency = "EUR") =>
  new Intl.NumberFormat("en-IE", { style: "currency", currency }).format((cents ?? 0) / 100);

export const num = (v: number | null | undefined) => new Intl.NumberFormat("en-IE").format(v ?? 0);

export const date = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—";

export const dateTime = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

export function KpiCard({
  label, value, hint, icon: Icon, tone = "default",
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: "default" | "success" | "warning" | "destructive" | "primary";
}) {
  const tones: Record<string, string> = {
    default: "text-foreground",
    primary: "text-primary",
    success: "text-success",
    warning: "text-warning",
    destructive: "text-destructive",
  };
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
        {Icon ? <Icon className={cn("size-4", tones[tone])} /> : null}
      </div>
      <div className={cn("mt-2 text-2xl font-semibold tabular-nums", tones[tone])}>{value}</div>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function StatusPill({ value }: { value: string | null | undefined }) {
  const v = (value ?? "").toLowerCase();
  const map: Record<string, string> = {
    active: "bg-success/10 text-success border-success/20",
    succeeded: "bg-success/10 text-success border-success/20",
    ok: "bg-success/10 text-success border-success/20",
    trialing: "bg-info/10 text-info border-info/20",
    pending: "bg-warning/15 text-warning border-warning/25",
    past_due: "bg-warning/15 text-warning border-warning/25",
    received: "bg-info/10 text-info border-info/20",
    canceled: "bg-muted text-muted-foreground border-border",
    expired: "bg-muted text-muted-foreground border-border",
    incomplete: "bg-muted text-muted-foreground border-border",
    failed: "bg-destructive/10 text-destructive border-destructive/20",
    refunded: "bg-destructive/10 text-destructive border-destructive/20",
  };
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize",
      map[v] ?? "bg-muted text-muted-foreground border-border")}>
      {v ? v.replace(/_/g, " ") : "—"}
    </span>
  );
}

export function PlanPill({ plan }: { plan: string | null | undefined }) {
  const p = (plan ?? "free").toLowerCase();
  const map: Record<string, string> = {
    free: "bg-muted text-muted-foreground border-border",
    pro: "bg-primary/10 text-primary border-primary/20",
    business: "bg-info/10 text-info border-info/20",
  };
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize", map[p] ?? map.free)}>
      {p}
    </span>
  );
}

/** Loading / error / empty handling shared by every admin table. */
export function DataState({
  loading, error, empty, emptyLabel, onRetry, children,
}: {
  loading: boolean;
  error: unknown;
  empty: boolean;
  emptyLabel: string;
  onRetry?: () => void;
  children: ReactNode;
}) {
  if (loading)
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading…
      </div>
    );
  if (error)
    return (
      <div className="flex flex-col items-center gap-3 py-14 text-center">
        <AlertTriangle className="size-6 text-destructive" />
        <p className="text-sm text-muted-foreground">
          {String((error as { message?: string })?.message ?? "This data could not be loaded.")}
        </p>
        {onRetry ? (
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="mr-2 size-3.5" /> Retry
          </Button>
        ) : null}
      </div>
    );
  if (empty)
    return (
      <div className="flex flex-col items-center gap-2 py-14 text-center">
        <Inbox className="size-6 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">{emptyLabel}</p>
      </div>
    );
  return <>{children}</>;
}

export function Pager({
  offset, limit, total, onChange,
}: {
  offset: number;
  limit: number;
  total: number;
  onChange: (offset: number) => void;
}) {
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(offset + limit, total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground">
      <span>
        {from}–{to} of {num(total)}
      </span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>
          Previous
        </Button>
        <Button variant="outline" size="sm" disabled={to >= total} onClick={() => onChange(offset + limit)}>
          Next
        </Button>
      </div>
    </div>
  );
}

export function AdminPageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions}
    </div>
  );
}

/** Horizontally scrollable table shell — keeps wide tables usable on mobile. */
export function TableShell({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">{children}</table>
    </div>
  );
}

export const thCls = "px-4 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground";
export const tdCls = "px-4 py-3 align-middle";
