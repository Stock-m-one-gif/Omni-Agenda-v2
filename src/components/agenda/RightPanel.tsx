import { Check, Pencil, Trash2, AlertCircle, Clock, CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Agenda, AgendaEvent } from "@/lib/agenda-types";
import { EVENT_TYPE_META } from "@/lib/agenda-types";
import { todayLocalIso, parseLocalDate } from "@/lib/date-utils";

interface Props {
  events: AgendaEvent[];
  agendaMap: Record<string, Agenda>;
  onComplete: (id: string) => void;
  onEdit: (e: AgendaEvent) => void;
  onDelete: (id: string) => void;
}

export function RightPanel({ events, agendaMap, onComplete, onEdit, onDelete }: Props) {
  const today = todayLocalIso();
  const overdue = events.filter((e) => e.status !== "completed" && e.date < today);
  const todays = events.filter((e) => e.date === today);
  const upcoming = events
    .filter((e) => e.status !== "completed" && e.date > today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 8);

  return (
    <aside className="hidden xl:flex w-80 shrink-0 flex-col border-l bg-card/40 overflow-y-auto scrollbar-thin">
      <div className="p-4 border-b">
        <h3 className="font-semibold">Smart panel</h3>
        <p className="text-xs text-muted-foreground">Stay on top of what matters</p>
      </div>

      <Section
        title="Overdue"
        icon={<AlertCircle className="h-4 w-4 text-destructive" />}
        empty="Nothing overdue. Nice."
        events={overdue}
        agendaMap={agendaMap}
        onComplete={onComplete}
        onEdit={onEdit}
        onDelete={onDelete}
        accent="destructive"
      />
      <Section
        title="Today"
        icon={<Clock className="h-4 w-4 text-primary" />}
        empty="Nothing scheduled today."
        events={todays}
        agendaMap={agendaMap}
        onComplete={onComplete}
        onEdit={onEdit}
        onDelete={onDelete}
        accent="primary"
      />
      <Section
        title="Upcoming"
        icon={<CalendarDays className="h-4 w-4 text-info" />}
        empty="No upcoming events."
        events={upcoming}
        agendaMap={agendaMap}
        onComplete={onComplete}
        onEdit={onEdit}
        onDelete={onDelete}
        accent="info"
      />
    </aside>
  );
}

function Section({
  title,
  icon,
  empty,
  events,
  agendaMap,
  onComplete,
  onEdit,
  onDelete,
  accent,
}: {
  title: string;
  icon: React.ReactNode;
  empty: string;
  events: AgendaEvent[];
  agendaMap: Record<string, Agenda>;
  onComplete: (id: string) => void;
  onEdit: (e: AgendaEvent) => void;
  onDelete: (id: string) => void;
  accent: string;
}) {
  return (
    <div className="p-4 border-b">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          {icon}
          <h4 className="text-sm font-semibold">{title}</h4>
        </div>
        <span
          className={cn(
            "text-[10px] font-bold px-2 py-0.5 rounded-full tabular-nums",
            accent === "destructive" && "bg-destructive/10 text-destructive",
            accent === "primary" && "bg-primary/10 text-primary",
            accent === "info" && "bg-info/10 text-info",
          )}
        >
          {events.length}
        </span>
      </div>
      {events.length === 0 ? (
        <div className="text-xs text-muted-foreground italic">{empty}</div>
      ) : (
        <div className="space-y-2">
          {events.map((ev) => {
            const agenda = agendaMap[ev.agenda_id];
            // Même repli que dans CalendarView : un type inconnu ne doit pas
            // faire tomber le panneau entier.
            const meta = EVENT_TYPE_META[ev.type] ?? EVENT_TYPE_META.custom;
            return (
              <div
                key={ev.id}
                className="group rounded-lg border bg-background p-2.5 hover:shadow-card transition-all"
              >
                <div className="flex items-start gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full mt-1.5 shrink-0"
                    style={{ backgroundColor: agenda?.color ?? "currentColor" }}
                  />
                  <div className="flex-1 min-w-0">
                    <div
                      className={cn(
                        "text-sm font-medium truncate",
                        ev.status === "completed" && "line-through text-muted-foreground",
                      )}
                    >
                      {ev.title}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span
                        className={cn(
                          "text-[10px] font-semibold px-1.5 py-0.5 rounded",
                          meta.bg,
                          meta.color,
                        )}
                      >
                        {meta.label}
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {agenda?.name ?? "—"} ·{" "}
                        {parseLocalDate(ev.date).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                        })}
                        {ev.time ? ` · ${ev.time}` : ""}
                      </span>
                    </div>
                  </div>
                  {ev.amount != null && (
                    <div className="text-xs font-semibold tabular-nums">${ev.amount}</div>
                  )}
                </div>
                <div className="flex justify-end gap-1 mt-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  <IconBtn
                    onClick={() => onComplete(ev.id)}
                    label="Complete"
                    className="hover:bg-success/15 hover:text-success"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </IconBtn>
                  <IconBtn onClick={() => onEdit(ev)} label="Edit">
                    <Pencil className="h-3.5 w-3.5" />
                  </IconBtn>
                  <IconBtn
                    onClick={() => onDelete(ev.id)}
                    label="Delete"
                    className="hover:bg-destructive/15 hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </IconBtn>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function IconBtn({
  children,
  onClick,
  label,
  className,
}: {
  children: React.ReactNode;
  onClick: () => void;
  label: string;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className={cn(
        "h-6 w-6 rounded-md flex items-center justify-center hover:bg-accent",
        className,
      )}
    >
      {children}
    </button>
  );
}
