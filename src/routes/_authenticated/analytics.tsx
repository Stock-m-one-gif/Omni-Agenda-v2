import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  ArrowLeft,
  Calendar as CalIcon,
  Download,
  FileSpreadsheet,
  FileText,
  TrendingUp,
  TrendingDown,
  Wallet,
  ListTodo,
  AlertCircle,
  Bell,
  Search,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Sparkles,
  BarChart3,
} from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from "recharts";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useAgendaStore, useUserProfile } from "@/lib/agenda-store";
import type { AgendaEvent, EventType, Status } from "@/lib/agenda-types";
import { EVENT_TYPE_META } from "@/lib/agenda-types";
import { toLocalIsoDate, parseLocalDate, todayLocalIso } from "@/lib/date-utils";
import { ProGate } from "@/components/agenda/ProGate";
import { useAccessScope } from "@/lib/use-access";
import { UpgradeDialog } from "@/components/agenda/UpgradeDialog";
import { useServerFn } from "@tanstack/react-start";
import { checkFeature } from "@/lib/billing.functions";
import { useSubscription } from "@/lib/subscription";
import type { FeatureKey } from "@/lib/plans";
import { BRAND_NAME, exportFileName, pageTitle } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/analytics")({
  ssr: false,
  head: () => ({ meta: [{ title: pageTitle("Analytics & Reports") }] }),
  component: AnalyticsPage,
});

type QuickRange = "today" | "week" | "month" | "quarter" | "year" | "custom";

// `task` ajouté : sans lui les tâches d'équipe existaient en base mais
// restaient absentes des filtres de cet écran.
const ALL_TYPES: EventType[] = [
  "custom",
  "task",
  "reminder",
  "revenue",
  "expense",
  "transfer",
  "purchase",
];
const ALL_STATUSES = ["upcoming", "overdue", "completed"] as const;
type StatusFilter = (typeof ALL_STATUSES)[number];

function startOfRange(r: QuickRange): { from: string; to: string } | null {
  const now = new Date();
  const start = new Date(now);
  const end = new Date(now);
  if (r === "custom") return null;
  if (r === "today") {
    /* same */
  } else if (r === "week") {
    const dow = (now.getDay() + 6) % 7; // Monday start
    start.setDate(now.getDate() - dow);
    end.setDate(start.getDate() + 6);
  } else if (r === "month") {
    start.setDate(1);
    end.setMonth(start.getMonth() + 1, 0);
  } else if (r === "quarter") {
    const q = Math.floor(now.getMonth() / 3);
    start.setMonth(q * 3, 1);
    end.setMonth(q * 3 + 3, 0);
  } else if (r === "year") {
    start.setMonth(0, 1);
    end.setMonth(11, 31);
  }
  return { from: toLocalIsoDate(start), to: toLocalIsoDate(end) };
}

function AnalyticsPage() {
  const { agendas, events, loading } = useAgendaStore();
  const { profile } = useUserProfile();
  const { can } = useSubscription();
  const access = useAccessScope();
  /** Restricted members without an export grant never see the export controls. */
  const canExport = access.canAnywhere("reports.export") || access.canAnywhere("analytics.export");
  const [gate, setGate] = useState<FeatureKey | null>(null);

  /**
   * Runs the export only when the plan allows it. The client check keeps the UI
   * instant; the server check is the authority before any file is produced.
   */
  const verifyFeature = useServerFn(checkFeature);
  const guardExport = (run: () => void) => async () => {
    if (!can("advanced_exports")) {
      setGate("advanced_exports");
      return;
    }
    try {
      const res = await verifyFeature({ data: { feature: "advanced_exports" } });
      if (!res.allowed) {
        setGate("advanced_exports");
        return;
      }
    } catch {
      toast.error("We could not verify your plan. Please try again.");
      return;
    }
    run();
  };

  const agendaMap = useMemo(() => {
    const m: Record<string, { name: string; color: string }> = {};
    for (const a of agendas) m[a.id] = { name: a.name, color: a.color };
    return m;
  }, [agendas]);

  // Filters
  const initial = startOfRange("month")!;
  const [quick, setQuick] = useState<QuickRange>("month");
  const [from, setFrom] = useState<string>(initial.from);
  const [to, setTo] = useState<string>(initial.to);
  const [agendaIds, setAgendaIds] = useState<Set<string>>(new Set());
  const [types, setTypes] = useState<Set<EventType>>(new Set());
  const [statuses, setStatuses] = useState<Set<StatusFilter>>(new Set());

  const applyQuick = (q: QuickRange) => {
    setQuick(q);
    const r = startOfRange(q);
    if (r) {
      setFrom(r.from);
      setTo(r.to);
    }
  };

  const filtered = useMemo(() => {
    const today = todayLocalIso();
    return events.filter((e) => {
      if (from && e.date < from) return false;
      if (to && e.date > to) return false;
      if (agendaIds.size && !agendaIds.has(e.agenda_id)) return false;
      if (types.size && !types.has(e.type)) return false;
      if (statuses.size) {
        const s: StatusFilter =
          e.status === "completed" ? "completed" : e.date < today ? "overdue" : "upcoming";
        if (!statuses.has(s)) return false;
      }
      return true;
    });
  }, [events, from, to, agendaIds, types, statuses]);

  // Overview
  const kpi = useMemo(() => {
    const today = todayLocalIso();
    const sum = (t: EventType) =>
      filtered.filter((x) => x.type === t).reduce((a, b) => a + (b.amount ?? 0), 0);
    const revenues = sum("revenue");
    const expenses = sum("expense") + sum("purchase");
    return {
      revenues,
      expenses,
      net: revenues - expenses,
      events: filtered.filter((e) => e.type === "custom").length,
      reminders: filtered.filter((e) => e.type === "reminder").length,
      upcoming: filtered.filter((e) => e.status !== "completed" && e.date >= today).length,
      overdue: filtered.filter((e) => e.status !== "completed" && e.date < today).length,
      total: filtered.length,
    };
  }, [filtered]);

  // Previous period comparison
  const prev = useMemo(() => {
    if (!from || !to) return null;
    const f = parseLocalDate(from);
    const t = parseLocalDate(to);
    const days = Math.max(1, Math.round((t.getTime() - f.getTime()) / 86400000) + 1);
    const pTo = new Date(f);
    pTo.setDate(pTo.getDate() - 1);
    const pFrom = new Date(pTo);
    pFrom.setDate(pFrom.getDate() - (days - 1));
    const pFromS = toLocalIsoDate(pFrom);
    const pToS = toLocalIsoDate(pTo);
    const inRange = events.filter((e) => e.date >= pFromS && e.date <= pToS);
    const sum = (type: EventType) =>
      inRange.filter((x) => x.type === type).reduce((a, b) => a + (b.amount ?? 0), 0);
    const revenues = sum("revenue");
    const expenses = sum("expense") + sum("purchase");
    return { revenues, expenses, net: revenues - expenses };
  }, [events, from, to]);

  const pct = (cur: number, prv: number) => {
    if (!prv) return cur ? 100 : 0;
    return ((cur - prv) / Math.abs(prv)) * 100;
  };

  // Charts
  const trend = useMemo(() => {
    const map = new Map<string, { date: string; Revenue: number; Expense: number }>();
    filtered.forEach((e) => {
      const k = e.date;
      const row = map.get(k) ?? { date: k, Revenue: 0, Expense: 0 };
      if (e.type === "revenue") row.Revenue += e.amount ?? 0;
      if (e.type === "expense" || e.type === "purchase") row.Expense += e.amount ?? 0;
      map.set(k, row);
    });
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [filtered]);

  const dailyActivity = useMemo(() => {
    const map = new Map<string, number>();
    filtered.forEach((e) => map.set(e.date, (map.get(e.date) ?? 0) + 1));
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, count]) => ({ date, count }));
  }, [filtered]);

  const monthlyActivity = useMemo(() => {
    const map = new Map<string, number>();
    filtered.forEach((e) => {
      const k = e.date.slice(0, 7);
      map.set(k, (map.get(k) ?? 0) + 1);
    });
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, count]) => ({ month, count }));
  }, [filtered]);

  const categoryBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    filtered.forEach((e) => {
      counts[e.type] = (counts[e.type] ?? 0) + 1;
    });
    return Object.entries(counts).map(([name, value]) => ({
      name: EVENT_TYPE_META[name as EventType]?.label ?? name,
      value,
      key: name,
    }));
  }, [filtered]);

  const agendaDistribution = useMemo(() => {
    const counts: Record<string, number> = {};
    filtered.forEach((e) => {
      counts[e.agenda_id] = (counts[e.agenda_id] ?? 0) + 1;
    });
    return Object.entries(counts).map(([id, value]) => ({
      name: agendaMap[id]?.name ?? "Unknown",
      value,
      color: agendaMap[id]?.color ?? "#8b5cf6",
    }));
  }, [filtered, agendaMap]);

  // Insights
  const insights = useMemo(() => {
    const out: string[] = [];
    if (prev) {
      const rp = pct(kpi.revenues, prev.revenues);
      const ep = pct(kpi.expenses, prev.expenses);
      out.push(
        `Revenue ${rp >= 0 ? "increased" : "decreased"} by ${Math.abs(rp).toFixed(1)}% vs previous period`,
      );
      out.push(
        `Expenses ${ep >= 0 ? "increased" : "decreased"} by ${Math.abs(ep).toFixed(1)}% vs previous period`,
      );
      out.push(
        `Net balance is ${kpi.net >= 0 ? "positive" : "negative"} at $${kpi.net.toLocaleString()}`,
      );
    }
    const topAgenda = agendaDistribution.slice().sort((a, b) => b.value - a.value)[0];
    if (topAgenda) out.push(`Most active agenda: ${topAgenda.name} (${topAgenda.value} entries)`);
    const expenseByCat: Record<string, number> = {};
    filtered
      .filter((e) => e.type === "expense" || e.type === "purchase")
      .forEach((e) => {
        expenseByCat[e.type] = (expenseByCat[e.type] ?? 0) + (e.amount ?? 0);
      });
    const topCat = Object.entries(expenseByCat).sort((a, b) => b[1] - a[1])[0];
    if (topCat)
      out.push(
        `Most expensive category: ${EVENT_TYPE_META[topCat[0] as EventType]?.label ?? topCat[0]} ($${topCat[1].toLocaleString()})`,
      );
    out.push(`Upcoming workload score: ${kpi.upcoming + kpi.overdue * 2} (overdue weighted 2×)`);
    return out;
  }, [kpi, prev, agendaDistribution, filtered]);

  // Exports
  const userName = profile?.display_name ?? "User";
  const rangeLabel = from && to ? `${from} → ${to}` : "All time";

  const exportCSV = () => {
    const rows = [
      ["Date", "Time", "Title", "Type", "Agenda", "Status", "Priority", "Amount", "Description"],
      ...filtered.map((e) => [
        e.date,
        e.time ?? "",
        e.title,
        e.type,
        agendaMap[e.agenda_id]?.name ?? "",
        e.status,
        e.priority,
        e.amount ?? "",
        (e.description ?? "").replace(/\n/g, " "),
      ]),
    ];
    const csv = rows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    triggerDownload(blob, exportFileName("report", todayLocalIso(), "csv"));
    toast.success("CSV exported");
  };

  const exportExcel = async () => {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    const overviewRows = [
      [`${BRAND_NAME} Report`],
      ["Generated for", userName],
      ["Generated on", new Date().toLocaleString()],
      ["Date range", rangeLabel],
      [],
      ["Total revenues", kpi.revenues],
      ["Total expenses", kpi.expenses],
      ["Net balance", kpi.net],
      ["Events", kpi.events],
      ["Reminders", kpi.reminders],
      ["Upcoming", kpi.upcoming],
      ["Overdue", kpi.overdue],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(overviewRows), "Overview");

    const groups: Record<string, AgendaEvent[]> = {
      Events: filtered.filter((e) => e.type === "custom"),
      Reminders: filtered.filter((e) => e.type === "reminder"),
      Revenues: filtered.filter((e) => e.type === "revenue"),
      Expenses: filtered.filter((e) => e.type === "expense"),
      Transfers: filtered.filter((e) => e.type === "transfer"),
      Purchases: filtered.filter((e) => e.type === "purchase"),
    };
    for (const [name, list] of Object.entries(groups)) {
      const rows = [
        ["Date", "Time", "Title", "Agenda", "Status", "Priority", "Amount", "Description"],
        ...list.map((e) => [
          e.date,
          e.time ?? "",
          e.title,
          agendaMap[e.agenda_id]?.name ?? "",
          e.status,
          e.priority,
          e.amount ?? "",
          e.description ?? "",
        ]),
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
    }
    XLSX.writeFile(wb, exportFileName("report", todayLocalIso(), "xlsx"));
    toast.success("Excel exported");
  };

  const exportPDF = async () => {
    const { default: jsPDF } = await import("jspdf");
    const autoTable = (await import("jspdf-autotable")).default;
    const doc = new jsPDF();
    const W = doc.internal.pageSize.getWidth();

    // Header / logo
    doc.setFillColor(139, 92, 246);
    doc.rect(0, 0, W, 28, "F");
    doc.setTextColor(255);
    doc.setFontSize(20);
    doc.setFont("helvetica", "bold");
    doc.text(BRAND_NAME, 14, 18);
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text("Analytics & Reporting Center", 14, 24);

    doc.setTextColor(0);
    doc.setFontSize(11);
    let y = 38;
    doc.text(`Prepared for: ${userName}`, 14, y);
    y += 6;
    doc.text(`Generated: ${new Date().toLocaleString()}`, 14, y);
    y += 6;
    doc.text(`Date range: ${rangeLabel}`, 14, y);
    y += 10;

    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text("Executive Summary", 14, y);
    y += 2;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);

    autoTable(doc, {
      startY: y + 4,
      head: [["Metric", "Value"]],
      body: [
        ["Total Revenues", `$${kpi.revenues.toLocaleString()}`],
        ["Total Expenses", `$${kpi.expenses.toLocaleString()}`],
        ["Net Balance", `$${kpi.net.toLocaleString()}`],
        ["Events", String(kpi.events)],
        ["Reminders", String(kpi.reminders)],
        ["Upcoming", String(kpi.upcoming)],
        ["Overdue", String(kpi.overdue)],
      ],
      theme: "grid",
      headStyles: { fillColor: [139, 92, 246] },
    });

    let lastY = (doc as any).lastAutoTable.finalY + 8;
    if (insights.length) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text("Key Insights", 14, lastY);
      lastY += 6;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      insights.forEach((i) => {
        doc.text(`• ${i}`, 14, lastY, { maxWidth: W - 28 });
        lastY += 6;
      });
      lastY += 4;
    }

    const tableGroups: [string, AgendaEvent[]][] = [
      ["Events", filtered.filter((e) => e.type === "custom")],
      ["Reminders", filtered.filter((e) => e.type === "reminder")],
      ["Revenues", filtered.filter((e) => e.type === "revenue")],
      ["Expenses", filtered.filter((e) => e.type === "expense")],
      ["Transfers", filtered.filter((e) => e.type === "transfer")],
      ["Purchases", filtered.filter((e) => e.type === "purchase")],
    ];
    for (const [name, list] of tableGroups) {
      if (!list.length) continue;
      if (lastY > 250) {
        doc.addPage();
        lastY = 20;
      }
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text(name, 14, lastY);
      lastY += 2;
      autoTable(doc, {
        startY: lastY + 2,
        head: [["Date", "Title", "Agenda", "Status", "Amount"]],
        body: list.map((e) => [
          e.date,
          e.title,
          agendaMap[e.agenda_id]?.name ?? "",
          e.status,
          e.amount != null ? `$${e.amount.toLocaleString()}` : "—",
        ]),
        theme: "striped",
        styles: { fontSize: 9 },
        headStyles: { fillColor: [139, 92, 246] },
      });
      lastY = (doc as any).lastAutoTable.finalY + 8;
    }

    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(120);
      doc.text(
        `${BRAND_NAME} • Page ${i} of ${pages}`,
        W / 2,
        doc.internal.pageSize.getHeight() - 8,
        { align: "center" },
      );
    }

    doc.save(exportFileName("report", todayLocalIso(), "pdf"));
    toast.success("PDF exported");
  };

  const PIE_COLORS = [
    "#8b5cf6",
    "#ec4899",
    "#f97316",
    "#22c55e",
    "#3b82f6",
    "#eab308",
    "#14b8a6",
    "#ef4444",
  ];

  return (
    <div className="min-h-screen bg-gradient-subtle">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b bg-card/70 backdrop-blur-md">
        <div className="flex items-center gap-3 px-4 sm:px-6 h-16 max-sm:gap-2 max-sm:px-3">
          <Button asChild variant="ghost" size="sm" className="gap-2 max-sm:w-8 max-sm:px-0 max-sm:shrink-0">
            <Link to="/app" aria-label="Back">
              <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">Back</span>
            </Link>
          </Button>
          <div className="flex items-center gap-2 max-sm:min-w-0 max-sm:gap-1.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-primary text-primary-foreground shadow-elegant max-sm:h-7 max-sm:w-7 max-sm:shrink-0 max-[360px]:hidden">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div className="leading-tight max-sm:min-w-0">
              <div className="text-sm font-semibold max-sm:whitespace-nowrap">Analytics & Reports</div>
              <div className="text-xs text-muted-foreground">Filter, analyze, export</div>
            </div>
          </div>
          {canExport && (
            <>
            <div className="ml-auto shrink-0 sm:hidden">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="gap-1 px-2">
                    <Download className="h-4 w-4" /> Export <ChevronDown className="h-3 w-3" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={guardExport(exportCSV)}>
                    <Download className="h-4 w-4" /> CSV
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={guardExport(exportExcel)}>
                    <FileSpreadsheet className="h-4 w-4" /> Excel
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={guardExport(exportPDF)}>
                    <FileText className="h-4 w-4" /> PDF Report
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="ml-auto hidden items-center gap-2 sm:flex">
              <Button
                onClick={guardExport(exportCSV)}
                variant="outline"
                size="sm"
                className="gap-2"
              >
                <Download className="h-4 w-4" />
                <span className="hidden sm:inline">CSV</span>
              </Button>
              <Button
                onClick={guardExport(exportExcel)}
                variant="outline"
                size="sm"
                className="gap-2"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span className="hidden sm:inline">Excel</span>
              </Button>
              <Button
                onClick={guardExport(exportPDF)}
                size="sm"
                className="gap-2 bg-gradient-primary text-primary-foreground"
              >
                <FileText className="h-4 w-4" />
                <span className="hidden sm:inline">PDF Report</span>
              </Button>
            </div>
            </>
          )}
        </div>
      </header>

      <main className="px-4 sm:px-6 py-6 max-w-[1600px] mx-auto space-y-6">
        {/* Filters */}
        <section className="rounded-2xl border bg-card shadow-card p-4 sm:p-5 animate-fade-in">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <CalIcon className="h-4 w-4 text-primary" /> Filters
            </h2>
            <button
              onClick={() => {
                applyQuick("month");
                setAgendaIds(new Set());
                setTypes(new Set());
                setStatuses(new Set());
              }}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Reset all
            </button>
          </div>

          <div className="grid gap-4 lg:grid-cols-4 max-sm:grid-cols-1">
            <div className="lg:col-span-2 space-y-2 max-sm:min-w-0">
              <Label>Date range</Label>
              <div className="flex flex-wrap gap-2">
                {(["today", "week", "month", "quarter", "year", "custom"] as QuickRange[]).map(
                  (q) => (
                    <button
                      key={q}
                      onClick={() => applyQuick(q)}
                      className={cn(
                        "px-3 py-1.5 text-xs rounded-full border transition-colors capitalize",
                        quick === q
                          ? "bg-primary text-primary-foreground border-primary shadow-soft"
                          : "bg-background hover:bg-muted",
                      )}
                    >
                      {q === "week"
                        ? "This Week"
                        : q === "month"
                          ? "This Month"
                          : q === "quarter"
                            ? "This Quarter"
                            : q === "year"
                              ? "This Year"
                              : q === "today"
                                ? "Today"
                                : "Custom"}
                    </button>
                  ),
                )}
              </div>
              <div className="flex gap-2 mt-2 max-sm:grid max-sm:grid-cols-2 max-sm:min-w-0">
                <Input
                  type="date"
                  aria-label="Start date"
                  value={from}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    setQuick("custom");
                  }}
                  className="h-9 max-sm:block max-sm:box-border max-sm:min-w-0 max-sm:w-full max-sm:max-w-full max-sm:px-2 max-sm:appearance-none max-sm:[&::-webkit-date-and-time-value]:min-w-0 max-sm:[&::-webkit-date-and-time-value]:text-left"
                />
                <Input
                  type="date"
                  aria-label="End date"
                  value={to}
                  onChange={(e) => {
                    setTo(e.target.value);
                    setQuick("custom");
                  }}
                  className="h-9 max-sm:block max-sm:box-border max-sm:min-w-0 max-sm:w-full max-sm:max-w-full max-sm:px-2 max-sm:appearance-none max-sm:[&::-webkit-date-and-time-value]:min-w-0 max-sm:[&::-webkit-date-and-time-value]:text-left"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Agendas</Label>
              <div className="flex flex-wrap gap-1.5">
                {agendas.map((a) => {
                  const on = agendaIds.has(a.id);
                  return (
                    <button
                      key={a.id}
                      onClick={() => toggle(agendaIds, a.id, setAgendaIds)}
                      className={cn(
                        "px-2.5 py-1 text-xs rounded-full border flex items-center gap-1.5 transition-all",
                        on
                          ? "border-transparent text-white shadow-soft"
                          : "bg-background hover:bg-muted",
                      )}
                      style={on ? { background: a.color } : undefined}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ background: a.color }} />
                      {a.name}
                    </button>
                  );
                })}
                {!agendas.length && (
                  <span className="text-xs text-muted-foreground">No agendas</span>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Types & status</Label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_TYPES.map((t) => {
                  const on = types.has(t);
                  return (
                    <button
                      key={t}
                      onClick={() => toggle(types, t, setTypes)}
                      className={cn(
                        "px-2.5 py-1 text-xs rounded-full border capitalize transition-colors",
                        on
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background hover:bg-muted",
                      )}
                    >
                      {EVENT_TYPE_META[t].label}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALL_STATUSES.map((s) => {
                  const on = statuses.has(s);
                  return (
                    <button
                      key={s}
                      onClick={() => toggle(statuses, s, setStatuses)}
                      className={cn(
                        "px-2.5 py-1 text-xs rounded-full border capitalize transition-colors",
                        on
                          ? "bg-foreground text-background border-foreground"
                          : "bg-background hover:bg-muted",
                      )}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* KPIs */}
        <section className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
          <KpiCard
            label="Revenues"
            value={`$${kpi.revenues.toLocaleString()}`}
            tone="success"
            icon={<TrendingUp className="h-4 w-4" />}
            delta={prev ? pct(kpi.revenues, prev.revenues) : undefined}
          />
          <KpiCard
            label="Expenses"
            value={`$${kpi.expenses.toLocaleString()}`}
            tone="destructive"
            icon={<TrendingDown className="h-4 w-4" />}
            delta={prev ? pct(kpi.expenses, prev.expenses) : undefined}
            invertDelta
          />
          <KpiCard
            label="Net balance"
            value={`${kpi.net >= 0 ? "+" : ""}$${kpi.net.toLocaleString()}`}
            tone={kpi.net >= 0 ? "primary" : "warning"}
            icon={<Wallet className="h-4 w-4" />}
            delta={prev ? pct(kpi.net, prev.net) : undefined}
          />
          <KpiCard
            label="Events"
            value={kpi.events.toString()}
            tone="info"
            icon={<CalIcon className="h-4 w-4" />}
          />
          <KpiCard
            label="Reminders"
            value={kpi.reminders.toString()}
            tone="primary"
            icon={<Bell className="h-4 w-4" />}
          />
          <KpiCard
            label="Upcoming"
            value={kpi.upcoming.toString()}
            tone="info"
            icon={<ListTodo className="h-4 w-4" />}
          />
          <KpiCard
            label="Overdue"
            value={kpi.overdue.toString()}
            tone="warning"
            icon={<AlertCircle className="h-4 w-4" />}
          />
        </section>

        {/* Insights */}
        {insights.length > 0 && (
          <ProGate feature="advanced_analytics" onUpgrade={setGate}>
            <section className="rounded-2xl border bg-card shadow-card p-4 sm:p-5">
              <h2 className="text-sm font-semibold flex items-center gap-2 mb-3">
                <Sparkles className="h-4 w-4 text-primary" /> Key insights
              </h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {insights.map((i, idx) => (
                  <div key={idx} className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
                    {i}
                  </div>
                ))}
              </div>
            </section>
          </ProGate>
        )}

        {/* Charts */}
        <ProGate feature="advanced_analytics" onUpgrade={setGate}>
          <section className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="Revenue vs Expense trend">
              {trend.length ? (
                <ResponsiveContainer width="100%" height={260}>
                  <AreaChart data={trend}>
                    <defs>
                      <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#22c55e" stopOpacity={0.5} />
                        <stop offset="100%" stopColor="#22c55e" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="exp" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#ef4444" stopOpacity={0.5} />
                        <stop offset="100%" stopColor="#ef4444" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                    <XAxis dataKey="date" fontSize={11} />
                    <YAxis fontSize={11} />
                    <Tooltip />
                    <Legend />
                    <Area type="monotone" dataKey="Revenue" stroke="#22c55e" fill="url(#rev)" />
                    <Area type="monotone" dataKey="Expense" stroke="#ef4444" fill="url(#exp)" />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <Empty />
              )}
            </ChartCard>

            <ChartCard title="Daily activity">
              {dailyActivity.length ? (
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={dailyActivity}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                    <XAxis dataKey="date" fontSize={11} />
                    <YAxis fontSize={11} allowDecimals={false} />
                    <Tooltip />
                    <Line
                      type="monotone"
                      dataKey="count"
                      stroke="#8b5cf6"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <Empty />
              )}
            </ChartCard>

            <ChartCard title="Monthly activity">
              {monthlyActivity.length ? (
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={monthlyActivity}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                    <XAxis dataKey="month" fontSize={11} />
                    <YAxis fontSize={11} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <Empty />
              )}
            </ChartCard>

            <ChartCard title="Category breakdown">
              {categoryBreakdown.length ? (
                <ResponsiveContainer width="100%" height={260}>
                  <PieChart>
                    <Pie
                      data={categoryBreakdown}
                      dataKey="value"
                      nameKey="name"
                      outerRadius={90}
                      label
                    >
                      {categoryBreakdown.map((_, i) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <Empty />
              )}
            </ChartCard>

            <ChartCard title="Agenda distribution" className="lg:col-span-2">
              {agendaDistribution.length ? (
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={agendaDistribution} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                    <XAxis type="number" fontSize={11} allowDecimals={false} />
                    <YAxis type="category" dataKey="name" fontSize={11} width={120} />
                    <Tooltip />
                    <Bar dataKey="value" radius={[0, 6, 6, 0]}>
                      {agendaDistribution.map((d, i) => (
                        <Cell key={i} fill={d.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <Empty />
              )}
            </ChartCard>
          </section>
        </ProGate>

        {/* Tables */}
        <section className="rounded-2xl border bg-card shadow-card p-4 sm:p-5">
          <h2 className="text-sm font-semibold mb-3">Detailed records</h2>
          <Tabs defaultValue="events">
            <TabsList className="flex flex-wrap h-auto">
              <TabsTrigger value="events">Events</TabsTrigger>
              <TabsTrigger value="reminders">Reminders</TabsTrigger>
              <TabsTrigger value="revenues">Revenues</TabsTrigger>
              <TabsTrigger value="expenses">Expenses</TabsTrigger>
              <TabsTrigger value="transfers">Transfers</TabsTrigger>
              <TabsTrigger value="purchases">Purchases</TabsTrigger>
            </TabsList>
            {(
              [
                ["events", "custom"],
                ["reminders", "reminder"],
                ["revenues", "revenue"],
                ["expenses", "expense"],
                ["transfers", "transfer"],
                ["purchases", "purchase"],
              ] as const
            ).map(([key, t]) => (
              <TabsContent key={key} value={key} className="mt-3">
                <DataTable rows={filtered.filter((e) => e.type === t)} agendaMap={agendaMap} />
              </TabsContent>
            ))}
          </Tabs>
        </section>

        {loading && <div className="text-center text-sm text-muted-foreground py-8">Loading…</div>}
        <UpgradeDialog feature={gate} onOpenChange={(o) => !o && setGate(null)} />
      </main>
    </div>
  );
}

function triggerDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toggle<T>(set: Set<T>, val: T, setter: (s: Set<T>) => void) {
  const next = new Set(set);
  if (next.has(val)) next.delete(val);
  else next.add(val);
  setter(next);
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
    </div>
  );
}

function Empty() {
  return (
    <div className="h-[260px] flex items-center justify-center text-sm text-muted-foreground">
      No data for this range
    </div>
  );
}

function ChartCard({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("rounded-2xl border bg-card shadow-card p-4", className)}>
      <h3 className="text-sm font-semibold mb-2">{title}</h3>
      {children}
    </div>
  );
}

function KpiCard({
  label,
  value,
  icon,
  tone,
  delta,
  invertDelta,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  tone: "success" | "destructive" | "primary" | "warning" | "info";
  delta?: number;
  invertDelta?: boolean;
}) {
  const toneBg: Record<string, string> = {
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
  const positiveIsGood = !invertDelta;
  const good = delta != null && (positiveIsGood ? delta >= 0 : delta <= 0);
  return (
    <div className="relative overflow-hidden rounded-xl border bg-card px-3 py-3 shadow-card">
      <div
        className={cn(
          "absolute inset-0 bg-gradient-to-br opacity-60 pointer-events-none",
          toneBg[tone],
        )}
      />
      <div className="relative">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
          <span
            className={cn(
              "flex h-6 w-6 items-center justify-center rounded-md bg-background/70",
              iconColor[tone],
            )}
          >
            {icon}
          </span>
        </div>
        <div className="mt-1 text-lg font-bold tabular-nums leading-tight">{value}</div>
        {delta != null && (
          <div
            className={cn(
              "text-[11px] mt-0.5 tabular-nums",
              good ? "text-success" : "text-destructive",
            )}
          >
            {delta >= 0 ? "▲" : "▼"} {Math.abs(delta).toFixed(1)}% vs prev
          </div>
        )}
      </div>
    </div>
  );
}

function DataTable({
  rows,
  agendaMap,
}: {
  rows: AgendaEvent[];
  agendaMap: Record<string, { name: string; color: string }>;
}) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: keyof AgendaEvent; dir: "asc" | "desc" }>({
    key: "date",
    dir: "desc",
  });
  const [page, setPage] = useState(0);
  const pageSize = 10;

  const filtered = useMemo(() => {
    let list = rows;
    if (q.trim()) {
      const s = q.toLowerCase();
      list = list.filter(
        (r) => r.title.toLowerCase().includes(s) || (r.description ?? "").toLowerCase().includes(s),
      );
    }
    list = list.slice().sort((a, b) => {
      const av = a[sort.key] ?? "";
      const bv = b[sort.key] ?? "";
      if (av < bv) return sort.dir === "asc" ? -1 : 1;
      if (av > bv) return sort.dir === "asc" ? 1 : -1;
      return 0;
    });
    return list;
  }, [rows, q, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const slice = filtered.slice(page * pageSize, page * pageSize + pageSize);

  const sortBy = (k: keyof AgendaEvent) =>
    setSort((s) => ({ key: k, dir: s.key === k && s.dir === "asc" ? "desc" : "asc" }));

  const csv = () => {
    const r = [
      ["Date", "Title", "Agenda", "Status", "Priority", "Amount"],
      ...filtered.map((e) => [
        e.date,
        e.title,
        agendaMap[e.agenda_id]?.name ?? "",
        e.status,
        e.priority,
        e.amount ?? "",
      ]),
    ];
    const blob = new Blob(
      [r.map((x) => x.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n")],
      { type: "text/csv" },
    );
    triggerDownload(blob, `omni-table-${todayLocalIso()}.csv`);
  };

  if (!rows.length)
    return (
      <div className="py-10 text-center text-sm text-muted-foreground">No records in range</div>
    );

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
            placeholder="Search..."
            className="pl-8 h-9"
          />
        </div>
        <Button variant="outline" size="sm" onClick={csv} className="gap-1.5">
          <Download className="h-3.5 w-3.5" /> CSV
        </Button>
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              {(
                [
                  "date",
                  "title",
                  "agenda_id",
                  "status",
                  "priority",
                  "amount",
                ] as (keyof AgendaEvent)[]
              ).map((k) => (
                <th
                  key={k as string}
                  onClick={() => sortBy(k)}
                  className="px-3 py-2 text-left cursor-pointer select-none whitespace-nowrap"
                >
                  <span className="inline-flex items-center gap-1">
                    {k === "agenda_id" ? "Agenda" : (k as string)}
                    <ArrowUpDown className="h-3 w-3 opacity-50" />
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slice.map((e) => (
              <tr key={e.id} className="border-t hover:bg-muted/30">
                <td className="px-3 py-2 tabular-nums">{e.date}</td>
                <td className="px-3 py-2 font-medium">{e.title}</td>
                <td className="px-3 py-2">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ background: agendaMap[e.agenda_id]?.color ?? "#999" }}
                    />
                    {agendaMap[e.agenda_id]?.name ?? "—"}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <Badge
                    variant={e.status === "completed" ? "secondary" : "outline"}
                    className="capitalize"
                  >
                    {e.status}
                  </Badge>
                </td>
                <td className="px-3 py-2 capitalize">{e.priority}</td>
                <td className="px-3 py-2 tabular-nums">
                  {e.amount != null ? `$${e.amount.toLocaleString()}` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {filtered.length} record{filtered.length === 1 ? "" : "s"}
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={page === 0}
            onClick={() => setPage((p) => p - 1)}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="tabular-nums">
            Page {page + 1} / {pages}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={page >= pages - 1}
            onClick={() => setPage((p) => p + 1)}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
