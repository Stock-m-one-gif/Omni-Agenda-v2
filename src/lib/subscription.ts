import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { effectiveLimits, hasFeatureAccess, resolvePlan } from "./entitlements";
import {
  type BillingCycle,
  type FeatureKey,
  type Plan,
  type SubscriptionStatus,
} from "./plans";
import { useIsAdmin } from "./use-admin";

export interface Subscription {
  plan: Plan;
  status: SubscriptionStatus;
  billing_cycle: BillingCycle | null;
  provider: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  trial_start: string | null;
  trial_end: string | null;
  past_due_since: string | null;
  seats: number;
}

const FREE_SUB: Subscription = {
  plan: "free",
  status: "active",
  billing_cycle: null,
  provider: null,
  current_period_start: null,
  current_period_end: null,
  cancel_at_period_end: false,
  trial_start: null,
  trial_end: null,
  past_due_since: null,
  seats: 1,
};

/**
 * Mirrors public.current_plan() in the database. The database remains the
 * source of truth — this is only used to decide what the UI offers.
 */
export const effectivePlan = (s: Subscription | null): Plan => resolvePlan(s);

export const useSubscription = () => {
  const q = useQuery({
    queryKey: ["subscription"],
    queryFn: async (): Promise<Subscription> => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return FREE_SUB;
      const { data, error } = await supabase
        .from("subscriptions")
        .select("*")
        .eq("user_id", userData.user.id)
        .maybeSingle();
      if (error) throw error;
      if (!data) return FREE_SUB;
      const row = data as any;
      return {
        plan: row.plan as Plan,
        status: row.status as SubscriptionStatus,
        billing_cycle: row.billing_cycle ?? null,
        provider: row.provider ?? null,
        current_period_start: row.current_period_start ?? null,
        current_period_end: row.current_period_end ?? null,
        cancel_at_period_end: !!row.cancel_at_period_end,
        trial_start: row.trial_start ?? null,
        trial_end: row.trial_end ?? null,
        past_due_since: row.past_due_since ?? null,
        seats: row.seats ?? 1,
      };
    },
    staleTime: 60_000,
  });

  // Platform owner = platform role, NOT a Business customer. Owners keep their
  // real (usually Free) plan but are exempt from customer limits/gates.
  const { isAdmin: isPlatformOwner } = useIsAdmin();
  const subscription = q.data ?? null;
  const plan: Plan = effectivePlan(subscription);

  const can = (feature: FeatureKey) => hasFeatureAccess(plan, feature, isPlatformOwner);

  // Platform owner = full platform access: no quota, no feature restriction.
  const limits = effectiveLimits(plan, isPlatformOwner);

  return {
    subscription,
    plan,
    limits,
    loading: q.isLoading,
    can,
    isFree: plan === "free",
    isPro: plan === "pro",
    isBusiness: plan === "business",
    isTrialing:
      subscription?.status === "trialing" &&
      !!subscription.trial_end &&
      new Date(subscription.trial_end) > new Date(),
    trialDaysLeft: trialDaysLeft(subscription),
    trialUsed: !!subscription?.trial_start,
    isPlatformOwner,
    /** @deprecated use isPlatformOwner — kept for existing call sites */
    isAdmin: isPlatformOwner,
    canStartTrial: !isPlatformOwner && !subscription?.trial_start && plan === "free",
    refetch: q.refetch,
  };
};

/** Whole days remaining in the trial, 0 when there is none. */
export const trialDaysLeft = (s: Subscription | null): number => {
  if (!s?.trial_end) return 0;
  const ms = new Date(s.trial_end).getTime() - Date.now();
  return ms <= 0 ? 0 : Math.ceil(ms / 86_400_000);
};

/** Starts the one-time 7-day Pro trial. The database enforces eligibility. */
export const TRIAL_DAYS = 7;

export const useStartTrial = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { error } = await (supabase as any).rpc("start_pro_trial");
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["subscription"] });
    },
  });
};

/** Turns a database plan-limit error into a friendly gate, if it is one. */
export const planLimitFeature = (err: unknown): FeatureKey | null => {
  const msg = (err as any)?.message ?? "";
  if (typeof msg !== "string") return null;
  if (msg.includes("PLAN_LIMIT_AGENDAS")) return "unlimited_agendas";
  if (msg.includes("PLAN_LIMIT_EVENTS")) return "unlimited_events";
  return null;
};

/** Never surface raw database/network errors to end users. */
export const friendlyError = (err: unknown, fallback = "Something went wrong. Please try again.") => {
  const msg = (err as any)?.message;
  if (typeof msg !== "string" || !msg) return fallback;
  if (msg.includes("PLAN_LIMIT_AGENDAS"))
    return "You reached your plan's personal agenda limit (Free 3, Pro 10). Upgrade for more.";
  if (msg.includes("PLAN_LIMIT_EVENTS")) return "The Free plan is limited to 100 events per month.";
  if (msg.includes("TRIAL_ALREADY_USED")) return "You have already used your free 7-day trial.";
  if (msg.includes("CODE_NOT_FOUND")) return "That promo code does not exist.";
  if (msg.includes("CODE_EXPIRED")) return "That promo code has expired.";
  if (msg.includes("CODE_EXHAUSTED")) return "That promo code has reached its usage limit.";
  if (msg.includes("CODE_ALREADY_USED")) return "You have already used that promo code.";
  if (msg.includes("CODE_WRONG_PLAN")) return "That promo code does not apply to this plan.";
  if (msg.includes("CODE_INACTIVE") || msg.includes("CODE_NOT_STARTED"))
    return "That promo code is not active.";
  if (msg.includes("CODE_NEW_USERS_ONLY")) return "That promo code is for new users only.";
  if (msg.includes("TRIAL_NOT_AVAILABLE")) return "You are already on a paid plan.";
  if (/Failed to fetch|NetworkError/i.test(msg)) return "Network problem — check your connection and try again.";
  if (/row-level security|permission denied|not authorized/i.test(msg))
    return "You don't have permission to do that.";
  if (/JWT|not authenticated/i.test(msg)) return "Your session expired. Please sign in again.";
  if (/duplicate key/i.test(msg)) return "That already exists.";
  return fallback;
};
