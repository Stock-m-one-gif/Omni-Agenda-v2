import { useCallback, useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAgendaStore, useUserProfile } from "./agenda-store";
import { parseLocalDate } from "./date-utils";
import { webPushActive } from "./web-push";
import type { AgendaEvent } from "./agenda-types";

export type NotificationKind = "reminder" | "upcoming" | "overdue";

export interface AppNotification {
  id: string;
  event_id: string | null;
  kind: NotificationKind;
  title: string;
  body: string | null;
  fire_at: string;
  read_at: string | null;
  created_at: string;
  dedupe_key: string | null;
}

export const LEAD_TIME_OPTIONS = [
  { value: 5, label: "5 minutes before" },
  { value: 15, label: "15 minutes before" },
  { value: 30, label: "30 minutes before" },
  { value: 60, label: "1 hour before" },
  { value: 1440, label: "1 day before" },
];

const LS_PERMISSION_PROMPTED = "omni_agenda_notif_prompted";

export const getNotificationPermission = (): NotificationPermission | "unsupported" => {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
};

export const requestNotificationPermission = async (): Promise<NotificationPermission | "unsupported"> => {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  try {
    const result = await Notification.requestPermission();
    localStorage.setItem(LS_PERMISSION_PROMPTED, "1");
    return result;
  } catch {
    return Notification.permission;
  }
};

export const hasBeenPrompted = (): boolean => {
  if (typeof window === "undefined") return true;
  return !!localStorage.getItem(LS_PERMISSION_PROMPTED);
};

const showBrowserNotification = async (title: string, body?: string) => {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  try {
    // Prefer service-worker notifications on mobile/PWA when available.
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, { body, icon: "/push-icon-192.png", badge: "/push-icon-192.png" });
        return;
      }
    }
    new Notification(title, { body, icon: "/push-icon-192.png" });
  } catch {
    // ignore
  }
};

/**
 * Hour used for all-day events (no time). MUST stay in sync with
 * queue_due_reminders() in the database, which also uses 09:00 local —
 * otherwise client and server compute different fire times.
 */
export const ALL_DAY_REMINDER_HOUR = 9;

const eventDateTime = (e: AgendaEvent): Date => {
  const base = parseLocalDate(e.date);
  if (e.time) {
    const [h, m] = e.time.split(":").map(Number);
    base.setHours(h ?? 0, m ?? 0, 0, 0);
  } else {
    base.setHours(ALL_DAY_REMINDER_HOUR, 0, 0, 0);
  }
  return base;
};

export const useNotifications = () => {
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: ["notifications"],
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<AppNotification[]> => {
      const { data, error } = await supabase
        .from("notifications" as any)
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return ((data ?? []) as any[]).map((r) => ({
        id: r.id,
        event_id: r.event_id,
        kind: r.kind,
        title: r.title,
        body: r.body,
        fire_at: r.fire_at,
        read_at: r.read_at,
        created_at: r.created_at,
        dedupe_key: r.dedupe_key,
      }));
    },
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ["notifications"] });

  const markRead = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("notifications" as any)
        .update({ read_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const markAllRead = useMutation({
    mutationFn: async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const { error } = await supabase
        .from("notifications" as any)
        .update({ read_at: new Date().toISOString() })
        .eq("user_id", u.user.id)
        .is("read_at", null);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("notifications" as any).delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const clearAll = useMutation({
    mutationFn: async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const { error } = await supabase
        .from("notifications" as any)
        .delete()
        .eq("user_id", u.user.id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const unreadCount = (q.data ?? []).filter((n) => !n.read_at).length;

  return {
    notifications: q.data ?? [],
    loading: q.isLoading,
    unreadCount,
    markRead: markRead.mutate,
    markAllRead: markAllRead.mutate,
    remove: remove.mutate,
    clearAll: clearAll.mutate,
  };
};

/**
 * Schedules and fires notifications on the client.
 * - Inserts a `notifications` row when due (deduped via dedupe_key).
 * - Triggers a browser Notification when permission is granted.
 * - Reschedules whenever events / lead-times change.
 */
export const useNotificationScheduler = () => {
  const qc = useQueryClient();
  const { events } = useAgendaStore();
  const { profile } = useUserProfile();
  const timers = useRef<number[]>([]);

  const fire = useCallback(
    async (params: {
      event: AgendaEvent;
      kind: NotificationKind;
      leadMinutes?: number;
      fireAt: Date;
    }) => {
      const { event, kind, leadMinutes, fireAt } = params;
      const dedupe_key = `${event.id}:${kind}:${leadMinutes ?? "now"}`;
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;

      const title =
        kind === "overdue"
          ? `Overdue: ${event.title}`
          : kind === "upcoming"
          ? `Coming up: ${event.title}`
          : leadMinutes && leadMinutes >= 1440
          ? `Tomorrow: ${event.title}`
          : leadMinutes
          ? `In ${leadMinutes < 60 ? `${leadMinutes} min` : `${leadMinutes / 60}h`}: ${event.title}`
          : `Reminder: ${event.title}`;
      const body = event.description ?? (event.time ? `At ${event.time}` : null);

      const { error } = await supabase.from("notifications" as any).insert({
        user_id: u.user.id,
        event_id: event.id,
        kind,
        title,
        body,
        fire_at: fireAt.toISOString(),
        dedupe_key,
      });
      // Unique violation = already fired, skip silently.
      if (error && !`${error.message}`.toLowerCase().includes("duplicate")) {
        return;
      }
      if (!error) {
        if (!webPushActive()) void showBrowserNotification(title, body ?? undefined);
        qc.invalidateQueries({ queryKey: ["notifications"] });
      }
    },
    [qc],
  );

  useEffect(() => {
    // Clear previous timers on any dependency change.
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];

    if (!profile?.notifications_enabled) return;
    if (typeof window === "undefined") return;

    const leadTimes = profile.notification_lead_times?.length
      ? profile.notification_lead_times
      : [15];
    const now = Date.now();
    const horizon = now + 24 * 60 * 60 * 1000; // 24h ahead

    for (const ev of events) {
      if (ev.status === "completed") continue;
      const when = eventDateTime(ev).getTime();

      // Overdue: fire immediately, deduped.
      if (when < now - 60_000) {
        // Only mark as overdue once per event (handled by dedupe key).
        fire({ event: ev, kind: "overdue", fireAt: new Date() });
        continue;
      }

      // Schedule lead-time reminders within the next 24h.
      for (const lead of leadTimes) {
        const fireTs = when - lead * 60_000;
        if (fireTs <= now - 30_000) continue; // already past
        if (fireTs > horizon) continue;
        const delay = Math.max(0, fireTs - now);
        const tid = window.setTimeout(() => {
          fire({ event: ev, kind: "reminder", leadMinutes: lead, fireAt: new Date() });
        }, delay);
        timers.current.push(tid);
      }
    }

    return () => {
      timers.current.forEach((id) => window.clearTimeout(id));
      timers.current = [];
    };
  }, [events, profile?.notifications_enabled, profile?.notification_lead_times, fire]);
};
