export type EventType =
  | "revenue"
  | "expense"
  | "transfer"
  | "reminder"
  | "purchase"
  // La base connaît ce type depuis le début : perm_module_for_type()
  // (migration 20260816193838) mappe 'task' vers le module de permissions
  // `tasks`. Il manquait uniquement côté front, si bien qu'une tâche
  // d'équipe affichée dans le calendrier faisait planter EventChip
  // (EVENT_TYPE_META[ev.type] renvoyait undefined).
  | "task"
  | "custom";
export type Priority = "low" | "medium" | "high";
export type Status = "pending" | "completed";

export interface Agenda {
  id: string;
  name: string;
  description?: string;
  color: string; // hex
  icon: string; // lucide icon name
  created_at: string;
}

export interface AgendaEvent {
  id: string;
  agenda_id: string;
  title: string;
  description?: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  amount?: number;
  type: EventType;
  priority: Priority;
  status: Status;
  created_at: string;
}

export const GLOBAL_AGENDA_ID = "__global__";

export const EVENT_TYPE_META: Record<
  EventType,
  { label: string; color: string; bg: string; ring: string }
> = {
  revenue: {
    label: "Revenue",
    color: "text-success",
    bg: "bg-success/10",
    ring: "ring-success/30",
  },
  expense: {
    label: "Expense",
    color: "text-destructive",
    bg: "bg-destructive/10",
    ring: "ring-destructive/30",
  },
  transfer: { label: "Transfer", color: "text-info", bg: "bg-info/10", ring: "ring-info/30" },
  reminder: {
    label: "Reminder",
    color: "text-primary",
    bg: "bg-primary/10",
    ring: "ring-primary/30",
  },
  purchase: {
    label: "Purchase",
    color: "text-warning",
    bg: "bg-warning/15",
    ring: "ring-warning/30",
  },
  task: { label: "Task", color: "text-info", bg: "bg-info/10", ring: "ring-info/30" },
  custom: { label: "Event", color: "text-foreground", bg: "bg-muted", ring: "ring-border" },
};

export const AGENDA_COLORS = [
  "#8b5cf6",
  "#ec4899",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#14b8a6",
  "#3b82f6",
  "#6366f1",
  "#ef4444",
  "#64748b",
];

export const AGENDA_ICONS = [
  "Home",
  "Briefcase",
  "Coffee",
  "User",
  "Heart",
  "Star",
  "Book",
  "ShoppingBag",
  "Plane",
  "Music",
  "Dumbbell",
  "GraduationCap",
  "Palette",
  "Camera",
  "Gift",
];
