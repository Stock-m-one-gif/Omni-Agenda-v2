import { supabase } from "@/integrations/supabase/client";

/** Insert a client-side activity log row (for events not captured by DB triggers, e.g. logins). */
export async function logActivity(input: {
  action: string;
  category: string;
  title: string;
  description?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return;
  await supabase.from("activity_logs" as any).insert({
    user_id: userData.user.id,
    action: input.action,
    category: input.category,
    title: input.title,
    description: input.description ?? null,
    metadata: input.metadata ?? null,
  });
}
