import { Rows3, Rows2, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toggle } from "@/components/ui/toggle";
import { cn } from "@/lib/utils";
import type { Agenda, AgendaEvent } from "@/lib/agenda-types";
import { EVENT_TYPE_META } from "@/lib/agenda-types";
import { toLocalIsoDate, parseLocalDate } from "@/lib/date-utils";

export type CalendarViewMode = "month" | "week" | "day" | "list";
export type CalendarDensity = "comfortable" | "compact";

interface Props {
  view: CalendarViewMode;
  onViewChange: (v: CalendarViewMode) => void;
  cursor: Date;
  onCursorChange: (d: Date) => void;
  events: AgendaEvent[];
  agendaMap: Record<string, Agenda>;
  activeAgenda?: Agenda | null;
  onEventClick: (e: AgendaEvent) => void;
  onDayClick: (d: Date) => void;
}

const fmt = toLocalIsoDate;
const isSameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

// Monday-first weekday index: Mon=0 .. Sun=6
const mondayIdx = (d: Date) => (d.getDay() + 6) % 7;
const WEEKDAYS_MON = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function CalendarView({
  view,
  onViewChange,
  cursor,
  onCursorChange,
  events,
  agendaMap,
  activeAgenda,
  onEventClick,
  onDayClick,
}: Props) {
  const [density, setDensity] = useState<CalendarDensity>("comfortable");
  const [scrollDir, setScrollDir] = useState<0 | -1 | 1>(0);
  const scrollTimeout = useRef<number | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const touchHandled = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = localStorage.getItem("agenda-density") as CalendarDensity | null;
    if (stored === "compact" || stored === "comfortable") setDensity(stored);
  }, []);
  useEffect(() => {
    if (typeof window !== "undefined") localStorage.setItem("agenda-density", density);
  }, [density]);

  const navigate = useCallback(
    (dir: -1 | 0 | 1) => {
      if (dir === 0) return onCursorChange(new Date());
      const d = new Date(cursor);
      if (view === "month" || view === "list") d.setMonth(d.getMonth() + dir);
      else if (view === "week") d.setDate(d.getDate() + dir * 7);
      else d.setDate(d.getDate() + dir);
      onCursorChange(d);
    },
    [cursor, onCursorChange, view],
  );

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      // Ignore if user is scrolling horizontally inside a day cell or similar
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const dir = e.deltaY > 0 ? 1 : -1;
      e.preventDefault();
      setScrollDir(dir as -1 | 1);
      navigate(dir as -1 | 1);
      if (scrollTimeout.current) window.clearTimeout(scrollTimeout.current);
      scrollTimeout.current = window.setTimeout(() => setScrollDir(0), 300);
    },
    [navigate],
  );

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStart.current = { x: t.clientX, y: t.clientY };
    touchHandled.current = false;
  }, []);

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (!touchStart.current || touchHandled.current) return;
      const t = e.touches[0];
      const dx = t.clientX - touchStart.current.x;
      const dy = t.clientY - touchStart.current.y;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        const dir: -1 | 1 = dx < 0 ? 1 : -1;
        setScrollDir(dir);
        navigate(dir);
        touchHandled.current = true;
        if (scrollTimeout.current) window.clearTimeout(scrollTimeout.current);
        scrollTimeout.current = window.setTimeout(() => setScrollDir(0), 300);
      }
    },
    [navigate],
  );

  const handleTouchEnd = useCallback(() => {
    touchStart.current = null;
  }, []);

  const title = (() => {
    const opts: Intl.DateTimeFormatOptions =
      view === "month"
        ? { month: "long", year: "numeric" }
        : view === "week"
          ? { month: "short", day: "numeric", year: "numeric" }
          : view === "day"
            ? { weekday: "long", month: "long", day: "numeric", year: "numeric" }
            : { month: "long", year: "numeric" };
    return cursor.toLocaleDateString(undefined, opts);
  })();

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="flex flex-wrap items-center gap-3 px-4 sm:px-6 py-2 border-b bg-card/30 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-2 max-sm:px-3">
        <div className="flex items-center gap-1 max-sm:col-start-2 max-sm:row-start-1">
          <Button variant="outline" size="sm" onClick={() => navigate(-1)} aria-label="Previous period" className="w-8 px-0 sm:hidden">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate(0)} aria-label="Today" className="gap-1.5 max-sm:w-8 max-sm:px-0">
            <CalendarDays className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Today</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate(1)} aria-label="Next period" className="w-8 px-0 sm:hidden">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex items-center gap-2 flex-1 min-w-0 max-sm:col-start-1 max-sm:row-start-1 max-sm:flex-col max-sm:items-start max-sm:gap-0">
          <h2
            className={cn(
              "text-base sm:text-lg font-semibold capitalize whitespace-nowrap transition-transform duration-200 max-sm:whitespace-normal max-sm:leading-tight",
              scrollDir === -1 && "-translate-x-2 opacity-70",
              scrollDir === 1 && "translate-x-2 opacity-70",
            )}
          >
            {title}
          </h2>
          <span className="text-muted-foreground/50 max-sm:hidden">·</span>
          <div className="contents max-sm:flex max-sm:items-center max-sm:gap-1.5 max-sm:min-w-0 max-sm:max-w-full">
          {activeAgenda ? (
            <>
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: activeAgenda.color }}
              />
              <span className="text-sm font-medium truncate max-sm:text-xs">{activeAgenda.name}</span>
            </>
          ) : (
            <>
              <span className="h-2.5 w-2.5 rounded-full bg-gradient-primary shrink-0" />
              <span className="text-sm font-medium max-sm:text-xs">Agenda Global</span>
            </>
          )}
          </div>
        </div>
        <div className="contents max-sm:col-span-2 max-sm:row-start-2 max-sm:flex max-sm:flex-row-reverse max-sm:items-center max-sm:gap-2">
        {view === "month" && (
          <Toggle
            pressed={density === "compact"}
            onPressedChange={(p) => setDensity(p ? "compact" : "comfortable")}
            size="sm"
            aria-label="Toggle compact density"
            title={density === "compact" ? "Compact view" : "Comfortable view"}
            className="gap-1.5 text-xs max-sm:shrink-0"
          >
            {density === "compact" ? (
              <Rows3 className="h-3.5 w-3.5" />
            ) : (
              <Rows2 className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">
              {density === "compact" ? "Compact" : "Comfortable"}
            </span>
          </Toggle>
        )}
        <Tabs
          value={view}
          onValueChange={(v) => onViewChange(v as CalendarViewMode)}
          className="max-sm:min-w-0 max-sm:flex-1"
        >
          <TabsList className="max-sm:grid max-sm:w-full max-sm:grid-cols-4">
            <TabsTrigger value="month" className="max-sm:px-1 max-sm:text-xs">Month</TabsTrigger>
            <TabsTrigger value="week" className="max-sm:px-1 max-sm:text-xs">Week</TabsTrigger>
            <TabsTrigger value="day" className="max-sm:px-1 max-sm:text-xs">Day</TabsTrigger>
            <TabsTrigger value="list" className="max-sm:px-1 max-sm:text-xs">List</TabsTrigger>
          </TabsList>
        </Tabs>
        </div>
      </div>

      <div
        className={cn(
          "flex-1 min-h-0 touch-pan-y",
          view === "month" ? "overflow-hidden" : "overflow-auto scrollbar-thin",
        )}
        onWheel={view !== "list" ? handleWheel : undefined}
        onTouchStart={view !== "list" ? handleTouchStart : undefined}
        onTouchMove={view !== "list" ? handleTouchMove : undefined}
        onTouchEnd={view !== "list" ? handleTouchEnd : undefined}
      >
        {view === "month" && (
          <MonthGrid
            cursor={cursor}
            events={events}
            agendaMap={agendaMap}
            density={density}
            onEventClick={onEventClick}
            onDayClick={onDayClick}
            scrollDir={scrollDir}
          />
        )}
        {view === "week" && (
          <WeekGrid
            cursor={cursor}
            events={events}
            agendaMap={agendaMap}
            onEventClick={onEventClick}
            onDayClick={onDayClick}
          />
        )}
        {view === "day" && (
          <DayGrid
            cursor={cursor}
            events={events}
            agendaMap={agendaMap}
            onEventClick={onEventClick}
          />
        )}
        {view === "list" && (
          <ListView
            cursor={cursor}
            events={events}
            agendaMap={agendaMap}
            onEventClick={onEventClick}
          />
        )}
      </div>
    </div>
  );
}

function EventChip({
  ev,
  agenda,
  onClick,
  dense = false,
  showTime = false,
}: {
  ev: AgendaEvent;
  agenda?: Agenda;
  onClick: () => void;
  dense?: boolean;
  showTime?: boolean;
}) {
  // Repli défensif : un type inconnu (donnée plus ancienne que le front, ou
  // ajouté côté base sans être déclaré ici) renvoyait undefined et faisait
  // tomber TOUTE la page d'accueil sur `meta.bg`. Une pastille au style
  // neutre vaut mieux qu'un écran blanc.
  const meta = EVENT_TYPE_META[ev.type] ?? EVENT_TYPE_META.custom;
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        "flex items-center gap-1 w-full text-left rounded-md ring-1 transition-all hover:translate-x-0.5",
        dense
          ? "px-1 py-[1px] text-[10px] leading-tight font-medium"
          : "px-1.5 py-1 text-[11px] font-medium",
        meta.bg,
        meta.color,
        meta.ring,
      )}
    >
      <span
        className={cn("rounded-full shrink-0", dense ? "h-1 w-1" : "h-1.5 w-1.5")}
        style={{ backgroundColor: agenda?.color ?? "currentColor" }}
      />
      {showTime && ev.time && <span className="tabular-nums opacity-60 text-[9px]">{ev.time}</span>}
      <span className="truncate flex-1">{ev.title}</span>
      {ev.amount != null && <span className="tabular-nums opacity-80">${ev.amount}</span>}
    </button>
  );
}

function MonthGrid({
  cursor,
  events,
  agendaMap,
  density,
  onEventClick,
  onDayClick,
  scrollDir,
}: {
  cursor: Date;
  events: AgendaEvent[];
  agendaMap: Record<string, Agenda>;
  density: CalendarDensity;
  onEventClick: (e: AgendaEvent) => void;
  onDayClick: (d: Date) => void;
  scrollDir?: 0 | -1 | 1;
}) {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const startOffset = mondayIdx(first);
  const gridStart = new Date(first);
  gridStart.setDate(first.getDate() - startOffset);
  const days: Date[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    days.push(d);
  }
  const today = new Date();
  const evByDate = new Map<string, AgendaEvent[]>();
  for (const e of events) {
    const k = e.date;
    const arr = evByDate.get(k) ?? [];
    arr.push(e);
    evByDate.set(k, arr);
  }

  const compact = density === "compact";
  const maxEvents = compact ? 4 : 2;

  return (
    <div
      className={cn("h-full flex flex-col", compact ? "px-3 sm:px-4 py-2" : "px-4 sm:px-6 py-3")}
    >
      <div
        className={cn(
          "grid grid-cols-7 gap-px text-[11px] font-medium text-muted-foreground",
          compact ? "mb-1" : "mb-1.5",
        )}
      >
        {WEEKDAYS_MON.map((d) => (
          <div key={d} className="px-2 py-1">
            {d}
          </div>
        ))}
      </div>
      <div
        className={cn(
          "grid grid-cols-7 grid-rows-6 flex-1 min-h-0 transition-transform duration-200 ease-out",
          compact ? "gap-1" : "gap-1.5",
          scrollDir === -1 && "translate-x-4 opacity-80",
          scrollDir === 1 && "-translate-x-4 opacity-80",
        )}
      >
        {days.map((d, i) => {
          const inMonth = d.getMonth() === cursor.getMonth();
          const isToday = isSameDay(d, today);
          const dayEvents = (evByDate.get(fmt(d)) ?? []).sort((a, b) =>
            (a.time ?? "").localeCompare(b.time ?? ""),
          );
          return (
            <button
              key={i}
              onClick={() => onDayClick(d)}
              className={cn(
                "min-h-0 rounded-lg border bg-card text-left transition-all hover:shadow-card hover:border-primary/30 flex flex-col overflow-hidden",
                compact ? "p-1" : "p-1.5",
                !inMonth && "opacity-40",
                isToday && "ring-2 ring-primary border-primary/40 shadow-elegant",
              )}
            >
              <div
                className={cn(
                  "flex items-center justify-between shrink-0",
                  compact ? "mb-0.5" : "mb-1",
                )}
              >
                <span
                  className={cn(
                    "font-semibold tabular-nums",
                    compact ? "text-[11px]" : "text-xs",
                    isToday &&
                      (compact
                        ? "flex h-4 w-4 items-center justify-center rounded-full bg-gradient-primary text-primary-foreground text-[10px]"
                        : "flex h-5 w-5 items-center justify-center rounded-full bg-gradient-primary text-primary-foreground text-[11px]"),
                  )}
                >
                  {d.getDate()}
                </span>
                {dayEvents.length > maxEvents && (
                  <span className="text-[9px] text-muted-foreground">
                    +{dayEvents.length - maxEvents}
                  </span>
                )}
              </div>
              <div
                className={cn(
                  "flex-1 min-h-0 overflow-hidden",
                  compact ? "space-y-[2px]" : "space-y-0.5",
                )}
              >
                {dayEvents.slice(0, maxEvents).map((ev) => (
                  <EventChip
                    key={ev.id}
                    ev={ev}
                    agenda={agendaMap[ev.agenda_id]}
                    onClick={() => onEventClick(ev)}
                    dense={compact}
                  />
                ))}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function WeekGrid({
  cursor,
  events,
  agendaMap,
  onEventClick,
  onDayClick,
}: {
  cursor: Date;
  events: AgendaEvent[];
  agendaMap: Record<string, Agenda>;
  onEventClick: (e: AgendaEvent) => void;
  onDayClick: (d: Date) => void;
}) {
  const start = new Date(cursor);
  start.setDate(cursor.getDate() - mondayIdx(cursor));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
  const today = new Date();

  return (
    <div className="px-4 sm:px-6 py-4 grid grid-cols-1 md:grid-cols-7 gap-3">
      {days.map((d) => {
        const isToday = isSameDay(d, today);
        const dayEvents = events
          .filter((e) => e.date === fmt(d))
          .sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
        return (
          <div
            key={d.toISOString()}
            className={cn(
              "rounded-xl border bg-card p-3 min-h-[260px] flex flex-col",
              isToday && "ring-2 ring-primary border-primary/40",
            )}
          >
            <button onClick={() => onDayClick(d)} className="mb-2 text-left">
              <div className="text-xs text-muted-foreground uppercase">
                {d.toLocaleDateString(undefined, { weekday: "short" })}
              </div>
              <div className={cn("text-2xl font-bold tabular-nums", isToday && "text-primary")}>
                {d.getDate()}
              </div>
            </button>
            <div className="space-y-1.5 flex-1 overflow-y-auto scrollbar-thin">
              {dayEvents.map((ev) => (
                <EventChip
                  key={ev.id}
                  ev={ev}
                  agenda={agendaMap[ev.agenda_id]}
                  onClick={() => onEventClick(ev)}
                  showTime
                />
              ))}
              {dayEvents.length === 0 && (
                <div className="text-xs text-muted-foreground italic mt-2">No events</div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function DayGrid({
  cursor,
  events,
  agendaMap,
  onEventClick,
}: {
  cursor: Date;
  events: AgendaEvent[];
  agendaMap: Record<string, Agenda>;
  onEventClick: (e: AgendaEvent) => void;
}) {
  const dayEvents = events
    .filter((e) => e.date === fmt(cursor))
    .sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  const hours = Array.from({ length: 24 }, (_, i) => i);

  return (
    <div className="px-4 sm:px-6 py-4 max-w-3xl mx-auto">
      <div className="rounded-xl border bg-card overflow-hidden">
        {hours.map((h) => {
          const hourStr = h.toString().padStart(2, "0");
          const eventsAtHour = dayEvents.filter((e) => (e.time ?? "").startsWith(hourStr));
          return (
            <div key={h} className="flex border-b last:border-b-0 min-h-[60px]">
              <div className="w-16 shrink-0 text-xs text-muted-foreground p-2 tabular-nums border-r">
                {hourStr}:00
              </div>
              <div className="flex-1 p-2 space-y-1">
                {eventsAtHour.map((ev) => (
                  <EventChip
                    key={ev.id}
                    ev={ev}
                    agenda={agendaMap[ev.agenda_id]}
                    onClick={() => onEventClick(ev)}
                    showTime
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {dayEvents.filter((e) => !e.time).length > 0 && (
        <div className="mt-4">
          <div className="text-xs font-semibold text-muted-foreground uppercase mb-2">All day</div>
          <div className="space-y-1.5">
            {dayEvents
              .filter((e) => !e.time)
              .map((ev) => (
                <EventChip
                  key={ev.id}
                  ev={ev}
                  agenda={agendaMap[ev.agenda_id]}
                  onClick={() => onEventClick(ev)}
                />
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ListView({
  cursor,
  events,
  agendaMap,
  onEventClick,
}: {
  cursor: Date;
  events: AgendaEvent[];
  agendaMap: Record<string, Agenda>;
  onEventClick: (e: AgendaEvent) => void;
}) {
  const ym = `${cursor.getFullYear()}-${(cursor.getMonth() + 1).toString().padStart(2, "0")}`;
  const filtered = events
    .filter((e) => e.date.startsWith(ym))
    .sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")));

  const grouped = new Map<string, AgendaEvent[]>();
  for (const e of filtered) {
    const arr = grouped.get(e.date) ?? [];
    arr.push(e);
    grouped.set(e.date, arr);
  }

  if (filtered.length === 0) {
    return <div className="p-10 text-center text-muted-foreground">No events this month.</div>;
  }

  return (
    <div className="px-4 sm:px-6 py-4 max-w-3xl mx-auto space-y-5">
      {[...grouped.entries()].map(([date, evs]) => {
        const d = parseLocalDate(date);
        return (
          <div key={date}>
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
              {d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
            </div>
            <div className="space-y-1.5 rounded-xl border bg-card p-3">
              {evs.map((ev) => (
                <EventChip
                  key={ev.id}
                  ev={ev}
                  agenda={agendaMap[ev.agenda_id]}
                  onClick={() => onEventClick(ev)}
                  showTime
                />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
