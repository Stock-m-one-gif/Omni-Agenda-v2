import { useMemo } from "react";
import { TrendingUp, TrendingDown, Wallet, ListTodo, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AgendaEvent } from "@/lib/agenda-types";
import { toLocalIsoDate } from "@/lib/date-utils";

export type StatsRange = "today" | "week" | "month" | "year";

interface Props {
  events: AgendaEvent[];
  range: StatsRange;
  onRangeChange: (r: StatsRange) => void;
}

const fmt = toLocalIsoDate;

export function StatsCards({ events, range, onRangeChange }: Props) {
  const stats = useMemo(() => {
    const now = new Date();
    const start = new Date(now);
    const end = new Date(now);
    if (range === "today") { /* same day */ }
    else if (range === "week") {
      start.setDate(now.getDate() - now.getDay());
      end.setDate(start.getDate() + 6);
    } else if (range === "month") {
      start.setDate(1);
      end.setMonth(start.getMonth() + 1, 0);
    } else {
      start.setMonth(0, 1);
      end.setMonth(11, 31);
    }
    const s = fmt(start), e = fmt(end);
    const inRange = events.filter((ev) => ev.date >= s && ev.date <= e);

    const revenues = inRange.filter((x) => x.type === "revenue").reduce((a, b) => a + (b.amount ?? 0), 0);
    const expenses = inRange.filter((x) => x.type === "expense" || x.type === "purchase").reduce((a, b) => a + (b.amount ?? 0), 0);
    const today = fmt(now);
    const upcoming = events.filter((x) => x.status !== "completed" && x.date >= today).length;
    const overdue = events.filter((x) => x.status !== "completed" && x.date < today).length;

    return { revenues, expenses, net: revenues - expenses, upcoming, overdue };
  }, [events, range]);

  return (
    <div className="px-4 sm:px-6 pt-3">
      <div className="flex items-center justify-between mb-2 max-sm:gap-1.5">
        <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider max-sm:shrink-0">Overview</h2>
        <Tabs value={range} onValueChange={(v) => onRangeChange(v as StatsRange)} className="max-sm:min-w-0">
          <TabsList className="h-8">
            <TabsTrigger value="today" className="text-xs max-sm:px-1.5">Today</TabsTrigger>
            <TabsTrigger value="week" className="text-xs max-sm:px-1.5">Week</TabsTrigger>
            <TabsTrigger value="month" className="text-xs max-sm:px-1.5">Month</TabsTrigger>
            <TabsTrigger value="year" className="text-xs max-sm:px-1.5">Year</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">

        <Card label="Revenues" value={`$${stats.revenues.toLocaleString()}`} icon={<TrendingUp className="h-4 w-4" />} tone="success" />
        <Card label="Expenses" value={`$${stats.expenses.toLocaleString()}`} icon={<TrendingDown className="h-4 w-4" />} tone="destructive" />
        <Card label="Net balance" value={`${stats.net >= 0 ? "+" : ""}$${stats.net.toLocaleString()}`} icon={<Wallet className="h-4 w-4" />} tone={stats.net >= 0 ? "primary" : "warning"} />
        <Card label="Upcoming" value={stats.upcoming.toString()} icon={<ListTodo className="h-4 w-4" />} tone="info" />
        <Card label="Overdue" value={stats.overdue.toString()} icon={<AlertCircle className="h-4 w-4" />} tone="warning" />
      </div>
    </div>
  );
}

function Card({ label, value, icon, tone }: { label: string; value: string; icon: React.ReactNode; tone: "success" | "destructive" | "primary" | "warning" | "info" }) {
  const toneClasses: Record<string, string> = {
    success: "from-success/15 to-success/5",
    destructive: "from-destructive/15 to-destructive/5",
    primary: "from-primary/15 to-primary/5",
    warning: "from-warning/20 to-warning/5",
    info: "from-info/15 to-info/5",
  };
  const iconColor: Record<string, string> = {
    success: "text-success",
    destructive: "text-destructive",
    primary: "text-primary",
    warning: "text-warning",
    info: "text-info",
  };
  return (
    <div className="relative overflow-hidden rounded-xl border bg-card px-3 py-2.5 shadow-card hover:shadow-elegant transition-shadow">
      <div className={cn("absolute inset-0 bg-gradient-to-br opacity-60 pointer-events-none", toneClasses[tone])} />
      <div className="relative">
        <div className="flex items-center justify-between max-sm:gap-1">
          <span className="text-[11px] font-medium text-muted-foreground max-sm:min-w-0">{label}</span>
          <span className={cn("flex h-6 w-6 items-center justify-center rounded-md bg-background/70 backdrop-blur-sm max-sm:shrink-0", iconColor[tone])}>
            {icon}
          </span>
        </div>
        <div className="mt-1 text-lg font-bold tabular-nums leading-tight">{value}</div>
      </div>
    </div>
  );
}
