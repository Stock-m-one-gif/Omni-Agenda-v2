import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sidebar } from "@/components/agenda/Sidebar";
import { MobileSidebarDrawer } from "@/components/agenda/MobileSidebarDrawer";
import { TopBar } from "@/components/agenda/TopBar";
import { CalendarView, type CalendarViewMode } from "@/components/agenda/CalendarView";
import { RightPanel } from "@/components/agenda/RightPanel";
import { StatsCards, type StatsRange } from "@/components/agenda/StatsCards";
import { AgendaDialog } from "@/components/agenda/AgendaDialog";
import { EventDialog } from "@/components/agenda/EventDialog";
import { useAgendaStore, useUserProfile } from "@/lib/agenda-store";
import { GLOBAL_AGENDA_ID, type Agenda, type AgendaEvent, type EventType } from "@/lib/agenda-types";
import { todayLocalIso, toLocalIsoDate } from "@/lib/date-utils";
import { UpgradeDialog } from "@/components/agenda/UpgradeDialog";
import { friendlyError, planLimitFeature, useSubscription } from "@/lib/subscription";
import type { FeatureKey } from "@/lib/plans";
import { toast } from "sonner";
import { BRAND_NAME } from "@/lib/brand";

export const Route = createFileRoute("/_authenticated/app")({
  ssr: false,
  head: () => ({
    meta: [
      { title: `${BRAND_NAME} — Multi-calendar management` },
      { name: "description", content: "Manage multiple calendars: Home, Work, custom agendas, all aggregated into Agenda Global." },
      { property: "og:title", content: `${BRAND_NAME} — Multi-calendar management` },
      { property: "og:description", content: "Manage multiple calendars: Home, Work, custom agendas, all aggregated into Agenda Global." },
      { property: "og:url", content: "https://nsmafr.lovable.app/" },
    ],
    links: [{ rel: "canonical", href: "https://nsmafr.lovable.app/" }],
  }),
  component: AgendaPage,
});

const todayIso = todayLocalIso;

function AgendaPage() {
  const store = useAgendaStore();
  const { plan } = useSubscription();
  const [gate, setGate] = useState<FeatureKey | null>(null);
  const { profile, updateProfile } = useUserProfile();
  const { agendas, events } = store;

  const [selectedAgendaId, setSelectedAgendaId] = useState<string>(GLOBAL_AGENDA_ID);
  const [view, setView] = useState<CalendarViewMode>("month");
  const [cursor, setCursor] = useState(new Date());
  const [search, setSearch] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [statsRange, setStatsRange] = useState<StatsRange>("month");

  // Apply profile preferences on first load
  const [appliedProfile, setAppliedProfile] = useState(false);
  useEffect(() => {
    if (profile && !appliedProfile) {
      setView(profile.default_view);
      setAppliedProfile(true);
    }
  }, [profile, appliedProfile]);

  const dark = profile?.dark_mode ?? false;
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const [agendaDialogOpen, setAgendaDialogOpen] = useState(false);
  const [editingAgenda, setEditingAgenda] = useState<Agenda | null>(null);

  const [eventDialogOpen, setEventDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<AgendaEvent | null>(null);
  const [eventDefaults, setEventDefaults] = useState<{ agenda_id: string; date: string; type: EventType }>({
    agenda_id: "",
    date: todayIso(),
    type: "custom",
  });

  // Inline date filters removed — analytics now lives on the Analytics page.


  const agendaMap = useMemo(() => {
    const m: Record<string, Agenda> = {};
    for (const a of agendas) m[a.id] = a;
    return m;
  }, [agendas]);

  const eventCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const e of events) c[e.agenda_id] = (c[e.agenda_id] ?? 0) + 1;
    return c;
  }, [events]);

  const viewEvents = useMemo(() => {
    let list = events;
    if (selectedAgendaId !== GLOBAL_AGENDA_ID) {
      list = list.filter((e) => e.agenda_id === selectedAgendaId);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          (e.description ?? "").toLowerCase().includes(q) ||
          (agendaMap[e.agenda_id]?.name.toLowerCase().includes(q) ?? false),
      );
    }
    return list;
  }, [events, selectedAgendaId, search, agendaMap]);

  const openNewAgenda = () => { setEditingAgenda(null); setAgendaDialogOpen(true); };
  const openEditAgenda = (a: Agenda) => { setEditingAgenda(a); setAgendaDialogOpen(true); };
  const handleDeleteAgenda = async (a: Agenda) => {
    if (confirm(`Delete agenda "${a.name}" and all its events? This cannot be undone.`)) {
      await store.deleteAgenda(a.id);
      if (selectedAgendaId === a.id) setSelectedAgendaId(GLOBAL_AGENDA_ID);
    }
  };

  const openNewEvent = (type: EventType = "custom", date?: string) => {
    setEditingEvent(null);
    const agenda_id = selectedAgendaId !== GLOBAL_AGENDA_ID ? selectedAgendaId : (agendas[0]?.id ?? "");
    setEventDefaults({ agenda_id, date: date ?? todayIso(), type });
    setEventDialogOpen(true);
  };
  const openEditEvent = (e: AgendaEvent) => { setEditingEvent(e); setEventDialogOpen(true); };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-gradient-subtle">
      <h1 className="sr-only">${BRAND_NAME} — Multi-calendar management</h1>
      <MobileSidebarDrawer open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <Sidebar
          agendas={agendas}
          selectedId={selectedAgendaId}
          onSelect={(id) => { setSelectedAgendaId(id); setMobileSidebarOpen(false); }}
          onAdd={openNewAgenda}
          onEdit={openEditAgenda}
          onDelete={handleDeleteAgenda}
          eventCounts={eventCounts}
          globalCount={events.length}
          collapsed={sidebarCollapsed}
          onToggleCollapsed={() => setSidebarCollapsed((c) => !c)}
        />
      </MobileSidebarDrawer>

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          search={search}
          onSearch={setSearch}
          onQuickCreate={(t) => openNewEvent(t)}
          dark={dark}
          onToggleDark={() => updateProfile({ dark_mode: !dark })}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
        />


        <div className="flex flex-1 min-h-0">
          <main className="flex-1 flex flex-col min-w-0 animate-fade-in min-h-0">
            <StatsCards events={viewEvents} range={statsRange} onRangeChange={setStatsRange} />

            <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-2 border-b bg-card/20">
              <span className="text-xs text-muted-foreground tabular-nums">
                {viewEvents.length} event{viewEvents.length === 1 ? "" : "s"}
              </span>
              <Button asChild size="sm" variant="outline" className="gap-2">
                <Link to="/analytics"><BarChart3 className="h-4 w-4" /> Analytics & Reports</Link>
              </Button>
            </div>

            <CalendarView
              view={view}
              onViewChange={setView}
              cursor={cursor}
              onCursorChange={setCursor}
              events={viewEvents}
              agendaMap={agendaMap}
              activeAgenda={selectedAgendaId === GLOBAL_AGENDA_ID ? null : agendaMap[selectedAgendaId] ?? null}
              onEventClick={openEditEvent}
              onDayClick={(d) => openNewEvent("custom", toLocalIsoDate(d))}
            />
          </main>

          <RightPanel
            events={viewEvents}
            agendaMap={agendaMap}
            onComplete={(id) => store.updateEvent(id, { status: "completed" })}
            onEdit={openEditEvent}
            onDelete={(id) => store.deleteEvent(id)}
          />
        </div>
      </div>

      <AgendaDialog
        open={agendaDialogOpen}
        onOpenChange={setAgendaDialogOpen}
        agenda={editingAgenda}
        onSave={async (data) => {
          try {
            if (editingAgenda) await store.updateAgenda(editingAgenda.id, data);
            else {
              const a = await store.addAgenda(data);
              setSelectedAgendaId(a.id);
            }
          } catch (err) {
            const f = planLimitFeature(err);
            if (f) setGate(f);
            else toast.error(friendlyError(err));
          }
        }}
      />

      <EventDialog
        open={eventDialogOpen}
        onOpenChange={setEventDialogOpen}
        event={editingEvent}
        defaults={eventDefaults}
        agendas={agendas}
        onSave={async (data) => {
          try {
            if (editingEvent) await store.updateEvent(editingEvent.id, data);
            else await store.addEvent(data);
          } catch (err) {
            const f = planLimitFeature(err);
            if (f) setGate(f);
            else toast.error(friendlyError(err));
          }
        }}
        onDelete={(id) => store.deleteEvent(id)}
        onDuplicate={(id) => store.duplicateEvent(id)}
      />

      <UpgradeDialog feature={gate} onOpenChange={(o) => !o && setGate(null)} />
    </div>
  );
}
