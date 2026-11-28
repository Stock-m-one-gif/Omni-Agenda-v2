import { useState } from "react";
import { Globe, Plus, Pencil, Trash2, ChevronLeft, ChevronRight, Calendar, BarChart3, History, Sparkles, ShieldCheck, Users } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { GLOBAL_AGENDA_ID, type Agenda } from "@/lib/agenda-types";
import { AgendaIcon } from "./AgendaIcon";
import { useSubscription } from "@/lib/subscription";
import { useIsAdmin } from "@/lib/use-admin";
import { PLANS } from "@/lib/plans";
import { useAccessScope } from "@/lib/use-access";


interface Props {
  agendas: Agenda[];
  selectedId: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onEdit: (a: Agenda) => void;
  onDelete: (a: Agenda) => void;
  eventCounts: Record<string, number>;
  globalCount: number;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

export function Sidebar({
  agendas, selectedId, onSelect, onAdd, onEdit, onDelete,
  eventCounts, globalCount, collapsed, onToggleCollapsed,
}: Props) {
  const { plan, isFree } = useSubscription();
  const { isAdmin } = useIsAdmin();
  const access = useAccessScope();
  /** Restricted members only ever see modules they were granted. */
  const showAnalytics = access.canAnywhere("analytics.view") || access.canAnywhere("reports.view");
  const showActivity = access.canAnywhere("activity.view");
  const showTeam = access.canAnywhere("team.view");
  const showBilling = !access.restricted;
  /** Personal agendas keep their controls; granted ones follow the permission. */
  const agendaCan = (id: string, perm: string) =>
    !access.restricted || !access.allowedAgendaIds.includes(id) || access.can(id, perm);

  return (
    <aside
      className={cn(
        "relative flex flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-all duration-300",
        collapsed ? "w-16" : "w-72",
      )}
    >
      <div className="flex items-center gap-2 px-4 h-16 border-b border-sidebar-border">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-primary text-primary-foreground shadow-elegant shrink-0">
          <Calendar className="h-5 w-5" />
        </div>
        {!collapsed && (
          <div className="flex flex-col leading-tight">
            <span className="font-semibold">Agenda</span>
            <span className="text-xs text-muted-foreground">Multi-calendar</span>
          </div>
        )}
      </div>

      <button
        onClick={onToggleCollapsed}
        className="absolute -right-3 top-20 z-10 flex h-6 w-6 items-center justify-center rounded-full border bg-background shadow-soft hover:bg-accent"
        aria-label="Toggle sidebar"
      >
        {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
      </button>

      <div className="flex-1 overflow-y-auto scrollbar-thin py-3 px-2 space-y-1">
        <SidebarRow
          collapsed={collapsed}
          active={selectedId === GLOBAL_AGENDA_ID}
          onClick={() => onSelect(GLOBAL_AGENDA_ID)}
          color="var(--primary)"
          icon={<Globe className="h-4 w-4 text-primary-foreground" />}
          label="Agenda Global"
          count={globalCount}
          isGlobal
        />

        {!collapsed && (
          <div className="px-3 pt-4 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            My Agendas
          </div>
        )}

        {agendas.map((a) => (
          <AgendaRow
            key={a.id}
            agenda={a}
            collapsed={collapsed}
            active={selectedId === a.id}
            count={eventCounts[a.id] ?? 0}
            onSelect={() => onSelect(a.id)}
            onEdit={() => onEdit(a)}
            onDelete={() => onDelete(a)}
            canEdit={agendaCan(a.id, "agenda.edit")}
            canDelete={agendaCan(a.id, "agenda.delete")}
          />
        ))}
      </div>

      <div className="border-t border-sidebar-border p-2 space-y-1">
        {showBilling && !isAdmin && (
        <Button asChild variant={isFree ? "outline" : "ghost"} size="sm" className="w-full justify-start gap-2">
          <Link to="/pricing" aria-label="Plans and pricing" title="Plans and pricing">
            <Sparkles className="h-4 w-4 text-primary" />
            {!collapsed && (
              <span className="flex-1 text-left">
                {isFree ? "Upgrade plan" : `${PLANS[plan].name} plan`}
              </span>
            )}
          </Link>
        </Button>
        )}

        {showAnalytics && (
        <Button asChild variant="ghost" size="sm" className="w-full justify-start gap-2">
          <Link to="/analytics">
            <BarChart3 className="h-4 w-4" />
            {!collapsed && <span>Analytics & Reports</span>}
          </Link>
        </Button>
        )}
        {showActivity && (
        <Button asChild variant="ghost" size="sm" className="w-full justify-start gap-2">
          <Link to="/activity">
            <History className="h-4 w-4" />
            {!collapsed && <span>Activity History</span>}
          </Link>
        </Button>
        )}
        {showTeam && (
        <Button asChild variant="ghost" size="sm" className="w-full justify-start gap-2">
          <Link to="/team" aria-label="Team and organization" title="Team & organization">
            <Users className="h-4 w-4" />
            {!collapsed && <span>Team & Organization</span>}
          </Link>
        </Button>
        )}
        {isAdmin && (
          <Button asChild variant="ghost" size="sm" className="w-full justify-start gap-2 text-primary">
            <Link to="/admin" aria-label="Owner console" title="Owner console">
              <ShieldCheck className="h-4 w-4" />
              {!collapsed && <span>Owner Console</span>}
            </Link>
          </Button>
        )}

        <Button onClick={onAdd} className="w-full justify-start gap-2" size="sm">
          <Plus className="h-4 w-4" />
          {!collapsed && <span>Add Agenda</span>}
        </Button>
      </div>
    </aside>
  );
}

function SidebarRow({
  collapsed, active, onClick, color, icon, label, count, isGlobal,
}: {
  collapsed: boolean; active: boolean; onClick: () => void; color: string;
  icon: React.ReactNode; label: string; count: number; isGlobal?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-all",
        active ? "bg-accent text-accent-foreground shadow-soft" : "hover:bg-accent/50",
      )}
    >
      <div
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
        style={{ background: isGlobal ? "var(--gradient-primary)" : color }}
      >
        {icon}
      </div>
      {!collapsed && (
        <>
          <span className="flex-1 text-left truncate font-medium">{label}</span>
          <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
        </>
      )}
    </button>
  );
}

function AgendaRow({
  agenda, collapsed, active, count, onSelect, onEdit, onDelete, canEdit, canDelete,
}: {
  agenda: Agenda; collapsed: boolean; active: boolean; count: number;
  onSelect: () => void; onEdit: () => void; onDelete: () => void;
  canEdit: boolean; canDelete: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <div
      className={cn(
        "group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-all cursor-pointer",
        active ? "bg-accent text-accent-foreground shadow-soft" : "hover:bg-accent/50",
      )}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={onSelect}
    >
      <div
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white"
        style={{ backgroundColor: agenda.color }}
      >
        <AgendaIcon name={agenda.icon} className="h-4 w-4" />
      </div>
      {!collapsed && (
        <>
          <span className="flex-1 text-left truncate font-medium">{agenda.name}</span>
          {hovered && (canEdit || canDelete) ? (
            <div className="flex items-center gap-1">
              {canEdit && (
              <button
                onClick={(e) => { e.stopPropagation(); onEdit(); }}
                className="h-6 w-6 rounded-md flex items-center justify-center hover:bg-background"
                aria-label="Edit"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              )}
              {canDelete && (
              <button
                onClick={(e) => { e.stopPropagation(); onDelete(); }}
                className="h-6 w-6 rounded-md flex items-center justify-center hover:bg-destructive/15 hover:text-destructive"
                aria-label="Delete"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              )}
            </div>
          ) : (
            <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
          )}
        </>
      )}
    </div>
  );
}
