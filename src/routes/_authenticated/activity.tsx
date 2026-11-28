import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft, Search, Download, FileSpreadsheet, FileText,
  Plus, Pencil, Trash2, CheckCircle2, Bell, DollarSign, TrendingDown,
  ArrowLeftRight, ShoppingBag, Calendar as CalIcon, LogIn, History,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAgendaStore } from "@/lib/agenda-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { toLocalIsoDate } from "@/lib/date-utils";
import { pageTitle } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/activity")({
  ssr: false,
  head: () => ({ meta: [{ title: pageTitle("Activity History") }] }),
  component: ActivityPage,
});

type QuickRange = "today" | "week" | "month" | "custom" | "all";
type Category = "event" | "reminder" | "revenue" | "expense" | "transfer" | "purchase" | "notification" | "auth";

interface ActivityRow {
  id: string;
  action: string;
  category: Category | string;
  event_type: string | null;
  title: string;
  description: string | null;
  agenda_id: string | null;
  related_id: string | null;
  metadata: any;
  created_at: string;
}

const CATEGORY_META: Record<string, { label: string; icon: any; color: string; bg: string }> = {
  event:        { label: "Event",        icon: CalIcon,        color: "text-foreground", bg: "bg-muted" },
  reminder:     { label: "Reminder",     icon: Bell,           color: "text-primary",    bg: "bg-primary/10" },
  revenue:      { label: "Revenue",      icon: DollarSign,     color: "text-success",    bg: "bg-success/10" },
  expense:      { label: "Expense",      icon: TrendingDown,   color: "text-destructive",bg: "bg-destructive/10" },
  transfer:     { label: "Transfer",     icon: ArrowLeftRight, color: "text-info",       bg: "bg-info/10" },
  purchase:     { label: "Purchase",     icon: ShoppingBag,    color: "text-warning",    bg: "bg-warning/15" },
  notification: { label: "Notification", icon: Bell,           color: "text-primary",    bg: "bg-primary/10" },
  auth:         { label: "Login",        icon: LogIn,          color: "text-info",       bg: "bg-info/10" },
};

const ACTION_ICON: Record<string, any> = {
  created: Plus, updated: Pencil, deleted: Trash2, completed: CheckCircle2, login: LogIn, sent: Bell,
};

function rangeBounds(r: QuickRange, customFrom: string, customTo: string): { from: Date; to: Date } | null {
  const now = new Date();
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const end = new Date(now); end.setHours(23, 59, 59, 999);
  if (r === "all") return null;
  if (r === "today") return { from: start, to: end };
  if (r === "week") {
    const dow = (now.getDay() + 6) % 7;
    start.setDate(now.getDate() - dow);
    end.setDate(start.getDate() + 6); end.setHours(23, 59, 59, 999);
    return { from: start, to: end };
  }
  if (r === "month") {
    start.setDate(1); end.setMonth(start.getMonth() + 1, 0); end.setHours(23, 59, 59, 999);
    return { from: start, to: end };
  }
  // custom
  if (!customFrom || !customTo) return null;
  const f = new Date(customFrom + "T00:00:00");
  const t = new Date(customTo + "T23:59:59");
  return { from: f, to: t };
}

function formatRelative(d: Date) {
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return d.toLocaleDateString();
}

function ActivityPage() {
  const { agendas } = useAgendaStore();
  const agendaMap = useMemo(() => {
    const m: Record<string, { name: string; color: string }> = {};
    for (const a of agendas) m[a.id] = { name: a.name, color: a.color };
    return m;
  }, [agendas]);

  const [range, setRange] = useState<QuickRange>("month");
  const [customFrom, setCustomFrom] = useState(toLocalIsoDate(new Date()));
  const [customTo, setCustomTo] = useState(toLocalIsoDate(new Date()));
  const [cats, setCats] = useState<Set<Category>>(new Set());
  const [search, setSearch] = useState("");

  const activityQ = useQuery({
    queryKey: ["activity_logs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("activity_logs" as any)
        .select("*")
        .order("created_at", { ascending: false })
        .limit(2000);
      if (error) throw error;
      return (data ?? []) as unknown as ActivityRow[];
    },
  });

  const all = activityQ.data ?? [];

  const filtered = useMemo(() => {
    const b = rangeBounds(range, customFrom, customTo);
    const q = search.trim().toLowerCase();
    return all.filter((row) => {
      const t = new Date(row.created_at);
      if (b && (t < b.from || t > b.to)) return false;
      if (cats.size > 0 && !cats.has(row.category as Category)) return false;
      if (q) {
        const hay = `${row.title} ${row.description ?? ""} ${row.action} ${agendaMap[row.agenda_id ?? ""]?.name ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [all, range, customFrom, customTo, cats, search, agendaMap]);

  const stats = useMemo(() => {
    let total = filtered.length;
    let eventsCreated = 0, remindersCompleted = 0, revenueTx = 0, expenseTx = 0;
    for (const r of filtered) {
      if (r.category === "event" && r.action === "created") eventsCreated++;
      if (r.category === "reminder" && r.action === "completed") remindersCompleted++;
      if (r.category === "revenue") revenueTx++;
      if (r.category === "expense") expenseTx++;
    }
    return { total, eventsCreated, remindersCompleted, revenueTx, expenseTx };
  }, [filtered]);

  const toggleCat = (c: Category) => {
    setCats((prev) => { const n = new Set(prev); n.has(c) ? n.delete(c) : n.add(c); return n; });
  };

  // Group by date label
  const grouped = useMemo(() => {
    const groups: { label: string; rows: ActivityRow[] }[] = [];
    let currentKey = "";
    for (const row of filtered) {
      const d = new Date(row.created_at);
      const key = d.toDateString();
      if (key !== currentKey) {
        currentKey = key;
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const that = new Date(d); that.setHours(0, 0, 0, 0);
        const diffDays = Math.round((today.getTime() - that.getTime()) / 86400000);
        let label = d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
        if (diffDays === 0) label = `Today · ${label}`;
        else if (diffDays === 1) label = `Yesterday · ${label}`;
        groups.push({ label, rows: [] });
      }
      groups[groups.length - 1].rows.push(row);
    }
    return groups;
  }, [filtered]);

  const exportCSV = () => {
    const header = ["When","Action","Category","Type","Title","Description","Agenda"];
    const rows = filtered.map((r) => [
      new Date(r.created_at).toISOString(),
      r.action, r.category, r.event_type ?? "",
      r.title, r.description ?? "",
      agendaMap[r.agenda_id ?? ""]?.name ?? "",
    ]);
    const csv = [header, ...rows].map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `activity-${Date.now()}.csv`; a.click();
    URL.revokeObjectURL(url);
    toast.success("Exported CSV");
  };

  const exportExcel = async () => {
    const XLSX = await import("xlsx");
    const data = filtered.map((r) => ({
      When: new Date(r.created_at).toLocaleString(),
      Action: r.action, Category: r.category, Type: r.event_type ?? "",
      Title: r.title, Description: r.description ?? "",
      Agenda: agendaMap[r.agenda_id ?? ""]?.name ?? "",
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Activity");
    XLSX.writeFile(wb, `activity-${Date.now()}.xlsx`);
    toast.success("Exported Excel");
  };

  const exportPDF = async () => {
    const { default: jsPDF } = await import("jspdf");
    const autoTable = (await import("jspdf-autotable")).default;
    const doc = new jsPDF();
    doc.setFontSize(16); doc.text("Activity History", 14, 18);
    doc.setFontSize(10); doc.setTextColor(120);
    doc.text(`Generated ${new Date().toLocaleString()} · ${filtered.length} entries`, 14, 25);
    autoTable(doc, {
      startY: 32,
      head: [["When", "Action", "Category", "Title", "Agenda"]],
      body: filtered.map((r) => [
        new Date(r.created_at).toLocaleString(),
        r.action, r.category, r.title,
        agendaMap[r.agenda_id ?? ""]?.name ?? "",
      ]),
      styles: { fontSize: 8 },
    });
    doc.save(`activity-${Date.now()}.pdf`);
    toast.success("Exported PDF");
  };

  const CATEGORIES: Category[] = ["event","reminder","revenue","expense","transfer","purchase","notification","auth"];

  return (
    <div className="min-h-screen bg-gradient-subtle">
      <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="icon"><Link to="/app"><ArrowLeft className="h-4 w-4" /></Link></Button>
          <div className="flex-1">
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <History className="h-6 w-6 text-primary" /> Activity History
            </h1>
            <p className="text-sm text-muted-foreground">Complete timeline of everything that has happened in your agendas.</p>
          </div>
          <div className="hidden sm:flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={exportCSV}><Download className="h-4 w-4 mr-1.5" />CSV</Button>
            <Button size="sm" variant="outline" onClick={exportExcel}><FileSpreadsheet className="h-4 w-4 mr-1.5" />Excel</Button>
            <Button size="sm" variant="outline" onClick={exportPDF}><FileText className="h-4 w-4 mr-1.5" />PDF</Button>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { label: "Total", value: stats.total },
            { label: "Events created", value: stats.eventsCreated },
            { label: "Reminders done", value: stats.remindersCompleted },
            { label: "Revenue tx", value: stats.revenueTx },
            { label: "Expense tx", value: stats.expenseTx },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border bg-card p-4 shadow-soft">
              <div className="text-xs uppercase tracking-wider text-muted-foreground">{s.label}</div>
              <div className="text-2xl font-bold tabular-nums mt-1">{s.value}</div>
            </div>
          ))}
        </div>

        {/* Filters */}
        <div className="rounded-xl border bg-card p-4 space-y-4 shadow-soft">
          <div className="flex flex-wrap items-center gap-2">
            {(["today","week","month","custom","all"] as QuickRange[]).map((r) => (
              <Button key={r} size="sm" variant={range === r ? "default" : "outline"} onClick={() => setRange(r)} className="capitalize">
                {r === "all" ? "All time" : r === "custom" ? "Custom" : `This ${r === "today" ? "day" : r}`}
              </Button>
            ))}
            {range === "custom" && (
              <div className="flex items-center gap-2">
                <Input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="h-8 w-auto" />
                <span className="text-xs text-muted-foreground">to</span>
                <Input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="h-8 w-auto" />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {CATEGORIES.map((c) => {
              const meta = CATEGORY_META[c];
              const Icon = meta.icon;
              const active = cats.has(c);
              return (
                <button key={c} onClick={() => toggleCat(c)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition",
                    active ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:bg-accent",
                  )}>
                  <Icon className="h-3.5 w-3.5" /> {meta.label}
                </button>
              );
            })}
            {cats.size > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setCats(new Set())}>Clear</Button>
            )}
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search activity..." className="pl-9" />
          </div>

          <div className="flex sm:hidden items-center gap-2">
            <Button size="sm" variant="outline" onClick={exportCSV} className="flex-1"><Download className="h-4 w-4 mr-1.5" />CSV</Button>
            <Button size="sm" variant="outline" onClick={exportExcel} className="flex-1"><FileSpreadsheet className="h-4 w-4 mr-1.5" />Excel</Button>
            <Button size="sm" variant="outline" onClick={exportPDF} className="flex-1"><FileText className="h-4 w-4 mr-1.5" />PDF</Button>
          </div>
        </div>

        {/* Timeline */}
        <div className="space-y-6">
          {activityQ.isLoading && <div className="text-center text-muted-foreground py-8">Loading activity…</div>}
          {!activityQ.isLoading && grouped.length === 0 && (
            <div className="text-center text-muted-foreground py-12 rounded-xl border bg-card">
              No activity matches the current filters.
            </div>
          )}
          {grouped.map((g) => (
            <div key={g.label}>
              <div className="text-xs uppercase tracking-wider font-semibold text-muted-foreground mb-3 px-1">{g.label}</div>
              <ol className="relative border-l-2 border-border ml-3 space-y-3">
                {g.rows.map((row) => {
                  const meta = CATEGORY_META[row.category] ?? CATEGORY_META.event;
                  const Icon = ACTION_ICON[row.action] ?? meta.icon;
                  const ag = row.agenda_id ? agendaMap[row.agenda_id] : null;
                  const date = new Date(row.created_at);
                  return (
                    <li key={row.id} className="ml-5">
                      <span className={cn(
                        "absolute -left-[14px] flex h-7 w-7 items-center justify-center rounded-full ring-4 ring-background",
                        meta.bg,
                      )}>
                        <Icon className={cn("h-3.5 w-3.5", meta.color)} />
                      </span>
                      <div className="rounded-lg border bg-card px-4 py-3 shadow-soft hover:shadow-elegant transition">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Badge variant="secondary" className="capitalize text-[10px]">{row.action}</Badge>
                              <span className={cn("text-[10px] uppercase tracking-wider font-semibold", meta.color)}>{meta.label}</span>
                              {ag && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: ag.color }} />
                                  {ag.name}
                                </span>
                              )}
                            </div>
                            <div className="font-medium text-sm mt-1 truncate">{row.title}</div>
                            {row.description && (
                              <div className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{row.description}</div>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs text-muted-foreground tabular-nums">{formatRelative(date)}</div>
                            <div className="text-[10px] text-muted-foreground/70 tabular-nums">
                              {date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </div>
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
