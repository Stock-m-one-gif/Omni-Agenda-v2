/**
 * Pure, shared entitlement logic.
 *
 * The SAME functions are used on the client (for UX) and on the server
 * (for authorization), so a Free user can never see one answer in the UI
 * and get another one from the backend.
 */
import {
  ALL_LEAD_TIMES,
  FEATURE_META,
  PLANS,
  planRank,
  type FeatureKey,
  type Plan,
  type PlanLimits,
  type SubscriptionStatus,
} from "./plans";

export interface SubscriptionLike {
  plan: Plan;
  status: SubscriptionStatus | string;
  current_period_end?: string | null;
  trial_end?: string | null;
  past_due_since?: string | null;
}

/** A failed renewal gets a bounded 7-day recovery window, never indefinite access. */
const PAST_DUE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Mirrors public.current_plan() in the database.
 * Canceled subscriptions keep access until the paid period ends.
 */
export const resolvePlan = (s: SubscriptionLike | null | undefined): Plan => {
  if (!s || s.plan === "free") return "free";
  if (s.status === "active") return s.plan;
  if (s.status === "trialing") {
    if (s.trial_end && new Date(s.trial_end) <= new Date()) return "free";
    return s.plan;
  }
  if (s.status === "past_due") {
    const since = s.past_due_since ? new Date(s.past_due_since).getTime() : Number.NaN;
    if (Number.isFinite(since) && Date.now() - since <= PAST_DUE_GRACE_MS) return s.plan;
    return "free";
  }
  if (s.status === "canceled" && s.current_period_end && new Date(s.current_period_end) > new Date())
    return s.plan;
  return "free";
};

export const limitsFor = (plan: Plan): PlanLimits => PLANS[plan].limits;

/**
 * The platform owner runs the SaaS and is never a customer: every limit is at
 * its most permissive value. Typed as the FULL PlanLimits on purpose — adding a
 * new limit breaks the build until an owner value is given, so the owner can
 * never be partially restricted again.
 */
export const PLATFORM_OWNER_LIMITS: PlanLimits = {
  agendas: null,
  eventsPerMonth: null,
  reminderLeadTimes: ALL_LEAD_TIMES,
  multipleReminders: true,
  maxTeamMembers: Number.MAX_SAFE_INTEGER,
  storageMb: Number.MAX_SAFE_INTEGER,
  analyticsLevel: "team",
  exportLevel: "full",
  aiAccess: "priority",
  advancedNotifications: true,
  sharedAgendas: true,
  prioritySupport: true,
};

/** Limits actually in force for a user, owner bypass included. */
export const effectiveLimits = (plan: Plan, isPlatformOwner = false): PlanLimits =>
  isPlatformOwner ? PLATFORM_OWNER_LIMITS : limitsFor(plan);

/** Central feature check — `canUseFeature(plan, "advanced_exports")`. */
export const canUseFeature = (plan: Plan, feature: FeatureKey): boolean =>
  planRank(plan) >= planRank(FEATURE_META[feature].requires);

/** Feature check including the platform-owner bypass. */
export const hasFeatureAccess = (plan: Plan, feature: FeatureKey, isPlatformOwner = false): boolean =>
  isPlatformOwner || canUseFeature(plan, feature);

/** Plan required for a feature, used to build upgrade messages. */
export const requiredPlan = (feature: FeatureKey): Plan => FEATURE_META[feature].requires;

/** User-facing upgrade message; never leaks technical details. */
export const upgradeMessage = (feature: FeatureKey): string => {
  const meta = FEATURE_META[feature];
  return `${meta.label} is part of the ${PLANS[meta.requires].name} plan. Upgrade to unlock it.`;
};

/** Quota helpers — null means unlimited. */
export const withinLimit = (used: number, limit: number | null) => limit === null || used < limit;
