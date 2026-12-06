/**
 * Server-side authorization for plan features and quotas.
 *
 * Frontend gating is UX only — this module is the enforcement point. It reads
 * the plan from the database (never from the request) and throws a typed
 * error the UI can turn into an upgrade prompt.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { canUseFeature, effectiveLimits, resolvePlan, upgradeMessage } from "./entitlements";
import type { FeatureKey, Plan } from "./plans";

type Client = SupabaseClient<Database>;

export class PlanError extends Error {
  constructor(
    public feature: FeatureKey,
    public requiredPlan: Plan,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Platform owner / super admin. This is a PLATFORM role, not a customer plan:
 * owners run the console and are exempt from customer plan limits, but they
 * are never reported as "Business customers".
 */
export const isPlatformOwner = async (supabase: Client, userId: string): Promise<boolean> => {
  const { data } = await (supabase as any).rpc("is_platform_owner", { _user_id: userId });
  return data === true;
};

/** Authoritative CUSTOMER plan for a user, read through their RLS-scoped client. */
export const getPlan = async (supabase: Client, userId: string): Promise<Plan> => {
  const { data } = await supabase
    .from("subscriptions")
    .select("plan, status, current_period_end, trial_end, past_due_since")
    .eq("user_id", userId)
    .maybeSingle();
  return resolvePlan(data);
};

/** Throws PlanError when the plan does not include the feature. */
export const assertFeature = async (supabase: Client, userId: string, feature: FeatureKey) => {
  const plan = await getPlan(supabase, userId);
  if (await isPlatformOwner(supabase, userId)) return plan;
  if (!canUseFeature(plan, feature)) {
    throw new PlanError(feature, plan, upgradeMessage(feature));
  }
  return plan;
};

/** Current usage against the plan's quotas — powers meters and backend checks. */
export const getUsage = async (supabase: Client, userId: string) => {
  const plan = await getPlan(supabase, userId);
  // Owner-aware: the platform owner must never appear near a quota.
  const owner = await isPlatformOwner(supabase, userId);
  const limits = effectiveLimits(plan, owner);

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const monthEnd = new Date(monthStart);
  monthEnd.setMonth(monthEnd.getMonth() + 1);

  const [agendas, events] = await Promise.all([
    supabase.from("agendas").select("id", { count: "exact", head: true }).eq("user_id", userId),
    supabase
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("date", monthStart.toISOString().slice(0, 10))
      .lt("date", monthEnd.toISOString().slice(0, 10)),
  ]);

  return {
    plan,
    limits,
    agendas: { used: agendas.count ?? 0, limit: limits.agendas },
    eventsThisMonth: { used: events.count ?? 0, limit: limits.eventsPerMonth },
  };
};
