import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Agenda, AgendaEvent, EventType, Priority, Status } from "./agenda-types";

export interface UserProfile {
  id: string;
  display_name: string | null;
  default_density: "comfortable" | "compact";
  default_view: "month" | "week" | "day" | "list";
  dark_mode: boolean;
  notifications_enabled: boolean;
  notification_lead_times: number[];
  /** IANA timezone name, e.g. "Africa/Casablanca". Never a fixed UTC offset. */
  timezone: string;
}

const mapAgenda = (row: any): Agenda => ({
  id: row.id,
  name: row.name,
  description: row.description ?? undefined,
  color: row.color,
  icon: row.icon,
  created_at: row.created_at,
});

const mapEvent = (row: any): AgendaEvent => ({
  id: row.id,
  agenda_id: row.agenda_id,
  title: row.title,
  description: row.description ?? undefined,
  date: row.date,
  time: row.time ?? undefined,
  amount: row.amount != null ? Number(row.amount) : undefined,
  type: row.type as EventType,
  priority: row.priority as Priority,
  status: row.status as Status,
  created_at: row.created_at,
});

export const useAgendaStore = () => {
  const qc = useQueryClient();

  const agendasQ = useQuery({
    queryKey: ["agendas"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("agendas")
        .select("*")
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []).map(mapAgenda);
    },
  });

  const eventsQ = useQuery({
    queryKey: ["events"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("events")
        .select("*")
        .order("date", { ascending: true });
      if (error) throw error;
      return (data ?? []).map(mapEvent);
    },
  });

  const invalidateAgendas = () => qc.invalidateQueries({ queryKey: ["agendas"] });
  const invalidateEvents = () => qc.invalidateQueries({ queryKey: ["events"] });

  const getUserId = async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw new Error("Not authenticated");
    return data.user.id;
  };

  const addAgenda = useCallback(
    async (a: Omit<Agenda, "id" | "created_at">): Promise<Agenda> => {
      const user_id = await getUserId();
      const { data, error } = await supabase
        .from("agendas")
        .insert({ user_id, name: a.name, description: a.description, color: a.color, icon: a.icon })
        .select()
        .single();
      if (error) throw error;
      invalidateAgendas();
      return mapAgenda(data);
    },
    [],
  );

  const updateAgenda = useCallback(async (id: string, patch: Partial<Agenda>) => {
    const { error } = await supabase
      .from("agendas")
      .update({
        name: patch.name,
        description: patch.description,
        color: patch.color,
        icon: patch.icon,
      })
      .eq("id", id);
    if (error) throw error;
    invalidateAgendas();
  }, []);

  const deleteAgenda = useCallback(async (id: string) => {
    const { error } = await supabase.from("agendas").delete().eq("id", id);
    if (error) throw error;
    invalidateAgendas();
    invalidateEvents();
  }, []);

  const addEvent = useCallback(async (e: Omit<AgendaEvent, "id" | "created_at">) => {
    const user_id = await getUserId();
    const { data, error } = await supabase
      .from("events")
      .insert({
        user_id,
        agenda_id: e.agenda_id,
        title: e.title,
        description: e.description,
        date: e.date,
        time: e.time,
        amount: e.amount,
        type: e.type,
        priority: e.priority,
        status: e.status,
      })
      .select()
      .single();
    if (error) throw error;
    invalidateEvents();
    return mapEvent(data);
  }, []);

  const updateEvent = useCallback(async (id: string, patch: Partial<AgendaEvent>) => {
    const { error } = await supabase
      .from("events")
      .update({
        agenda_id: patch.agenda_id,
        title: patch.title,
        description: patch.description,
        date: patch.date,
        time: patch.time,
        amount: patch.amount,
        type: patch.type,
        priority: patch.priority,
        status: patch.status,
      })
      .eq("id", id);
    if (error) throw error;
    invalidateEvents();
  }, []);

  const deleteEvent = useCallback(async (id: string) => {
    const { error } = await supabase.from("events").delete().eq("id", id);
    if (error) throw error;
    invalidateEvents();
  }, []);

  const deleteAllEvents = useCallback(async () => {
    const user_id = await getUserId();
    const { error } = await supabase.from("events").delete().eq("user_id", user_id);
    if (error) throw error;
    invalidateEvents();
  }, []);

  const duplicateEvent = useCallback(
    async (id: string) => {
      const ev = (eventsQ.data ?? []).find((e) => e.id === id);
      if (!ev) return;
      await addEvent({ ...ev, title: ev.title + " (copy)" });
    },
    [eventsQ.data, addEvent],
  );

  return {
    agendas: agendasQ.data ?? [],
    events: eventsQ.data ?? [],
    loading: agendasQ.isLoading || eventsQ.isLoading,
    addAgenda,
    updateAgenda,
    deleteAgenda,
    addEvent,
    updateEvent,
    deleteEvent,
    deleteAllEvents,
    duplicateEvent,
  };
};

export const useUserProfile = () => {
  const qc = useQueryClient();

  const profileQ = useQuery({
    queryKey: ["profile"],
    queryFn: async (): Promise<UserProfile | null> => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return null;
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userData.user.id)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const row = data as any;
      return {
        id: row.id,
        display_name: row.display_name,
        default_density: (row.default_density ?? "comfortable") as UserProfile["default_density"],
        default_view: (row.default_view ?? "month") as UserProfile["default_view"],
        dark_mode: !!row.dark_mode,
        notifications_enabled: row.notifications_enabled ?? true,
        notification_lead_times: Array.isArray(row.notification_lead_times)
          ? row.notification_lead_times
          : [15],
        timezone: row.timezone ?? "UTC",
      };
    },
  });

  const updateProfile = useCallback(async (patch: Partial<Omit<UserProfile, "id">>) => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) throw new Error("Not authenticated");
    const { error } = await supabase
      .from("profiles")
      .update({
        display_name: patch.display_name,
        default_density: patch.default_density,
        default_view: patch.default_view,
        dark_mode: patch.dark_mode,
        notifications_enabled: patch.notifications_enabled,
        notification_lead_times: patch.notification_lead_times,
        timezone: patch.timezone,
      } as any)
      .eq("id", userData.user.id);
    if (error) throw error;
    qc.invalidateQueries({ queryKey: ["profile"] });
  }, [qc]);

  return { profile: profileQ.data ?? null, loading: profileQ.isLoading, updateProfile };
};

/**
 * Keeps profiles.timezone in sync with the browser's real IANA zone.
 * The server queues reminders from date + time, which carry no zone, so it
 * needs this to know what "14:00" means. Writes only on an actual change,
 * and never breaks the app when it fails.
 */
export const useTimezoneSync = () => {
  const { profile, updateProfile } = useUserProfile();
  const done = useRef(false);

  useEffect(() => {
    if (!profile || done.current) return;
    let tz = "";
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
    } catch {
      return;
    }
    if (!tz || tz === profile.timezone) return;
    done.current = true;
    void updateProfile({ timezone: tz }).catch(() => {
      done.current = false;
    });
  }, [profile, updateProfile]);
};
