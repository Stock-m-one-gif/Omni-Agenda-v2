import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useNotificationScheduler } from "@/lib/notifications";
import { useTimezoneSync } from "@/lib/agenda-store";


export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user?.email_confirmed_at) throw redirect({ to: "/auth" });
    return { user: data.user };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  useNotificationScheduler();
  useTimezoneSync();
  return (
    <>
      <Outlet />
    </>
  );
}
