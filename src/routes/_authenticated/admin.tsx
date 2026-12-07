import { signOutWithPushCleanup } from "@/lib/web-push";
import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity, ArrowLeft, Building2, CreditCard, Gauge, LayoutDashboard, Loader2, LogOut,
  Menu, Settings, ShieldAlert, ShieldCheck, Ticket, TrendingUp, Users, X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { adminStatus } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { BRAND_NAME, pageTitle } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/admin")({
  ssr: false,
  head: () => ({ meta: [{ title: pageTitle("Owner Console") }, { name: "robots", content: "noindex" }] }),
  component: AdminLayout,
});

type NavItem = { to: string; label: string; icon: React.ComponentType<{ className?: string }>; exact?: boolean };

const NAV: NavItem[] = [
  { to: "/admin", label: "Overview", icon: LayoutDashboard, exact: true },
  { to: "/admin/users", label: "Users", icon: Users },
  { to: "/admin/subscriptions", label: "Subscriptions", icon: Gauge },
  { to: "/admin/payments", label: "Payments", icon: CreditCard },
  { to: "/admin/revenue", label: "Revenue", icon: TrendingUp },
  { to: "/admin/business", label: "Business Accounts", icon: Building2 },
  { to: "/admin/promos", label: "Promo Codes", icon: Ticket },
  { to: "/admin/activity", label: "System Activity", icon: Activity },
  { to: "/admin/settings", label: "Admin Settings", icon: Settings },
];

function AdminLayout() {
  const status = useServerFn(adminStatus);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin", "status"],
    queryFn: () => status(),
    staleTime: 60_000,
    retry: false,
  });
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const qc = useQueryClient();

  const signOut = async () => {
    await qc.cancelQueries();
    qc.clear();
    await signOutWithPushCleanup();
    navigate({ to: "/auth", replace: true });
  };

  if (isLoading)
    return (
      <div className="flex min-h-svh items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Checking permissions…
      </div>
    );

  if (isError || !data?.isAdmin) return <AccessDenied />;

  return (
    <div className="flex min-h-svh bg-background">
      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 w-64 shrink-0 border-r border-border bg-card transition-transform lg:static lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-14 items-center gap-2 border-b border-border px-4">
          <ShieldCheck className="size-5 text-primary" />
          <div className="leading-tight">
            <p className="text-sm font-semibold">Owner Console</p>
            <p className="text-[11px] text-muted-foreground">${BRAND_NAME} platform</p>
          </div>
          <button className="ml-auto lg:hidden" aria-label="Close admin menu" onClick={() => setOpen(false)}>
            <X className="size-4" />
          </button>
        </div>

        <nav className="space-y-1 p-3">
          {NAV.map((item) => {
            const active = item.exact ? pathname === item.to : pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to as never}
                onClick={() => setOpen(false)}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors",
                  active ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <item.icon className="size-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="absolute inset-x-0 bottom-0 space-y-1 border-t border-border p-3">
          <Link
            to="/app"
            className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft className="size-4" /> Back to {BRAND_NAME}
          </Link>
          <button
            onClick={signOut}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      </aside>

      {open ? <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setOpen(false)} /> : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-3 border-b border-border bg-card/60 px-4 backdrop-blur lg:hidden">
          <button aria-label="Open admin menu" onClick={() => setOpen(true)}>
            <Menu className="size-5" />
          </button>
          <span className="text-sm font-semibold">Owner Console</span>
        </header>
        <main className="min-w-0 flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function AccessDenied() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <ShieldAlert className="size-10 text-destructive" />
      <div>
        <h1 className="text-xl font-semibold">403 — Access denied</h1>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          This area is reserved for the ${BRAND_NAME} platform owner. Your account does not have owner access.
        </p>
      </div>
      <Button asChild variant="outline">
        <Link to="/app">Back to {BRAND_NAME}</Link>
      </Button>
    </div>
  );
}
